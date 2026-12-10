from collections import defaultdict
from datetime import date, timedelta

from django.db.models import Q
from django.utils import timezone

from common.models import Label
from timetrack.models import Concept, LabelTree, LabelTreeRelation, Metric, MetricMeasurement, Record, TimeEntry


def period_bounds(scale, anchor):
    if scale == 'week':
        start = anchor - timedelta(days=anchor.weekday())
        return start, start + timedelta(days=7)
    if scale == 'month':
        start = anchor.replace(day=1)
        end = date(start.year + (start.month == 12), 1 if start.month == 12 else start.month + 1, 1)
        return start, end
    if scale == 'year':
        return date(anchor.year, 1, 1), date(anchor.year + 1, 1, 1)
    raise ValueError('Escala inválida.')


def bucket_key(day, scale):
    if scale == 'week':
        return day.isoformat()
    if scale == 'month':
        return day.isoformat()
    return f'{day.year:04d}-{day.month:02d}'


def bucket_starts(start, end, scale):
    result = []
    cursor = start
    while cursor < end:
        result.append(bucket_key(cursor, scale))
        if scale in ('week', 'month'):
            cursor += timedelta(days=1)
        else:
            cursor = date(cursor.year + (cursor.month == 12), 1 if cursor.month == 12 else cursor.month + 1, 1)
    return result


def _tree_maps(tree_ids, visible_label_ids):
    relations = LabelTreeRelation.objects.filter(tree_id__in=tree_ids).values_list(
        'tree_id', 'source_label_id', 'related_label_id',
    )
    graphs = defaultdict(lambda: defaultdict(set))
    nodes = defaultdict(set)
    for tree_id, child, parent in relations:
        if child not in visible_label_ids or parent not in visible_label_ids:
            continue
        graphs[tree_id][child].add(parent)
        nodes[tree_id].update((child, parent))
    return graphs, nodes


def _ancestors(label_id, graph):
    result, pending = set(), [label_id]
    while pending:
        node = pending.pop()
        for parent in graph.get(node, ()):
            if parent not in result:
                result.add(parent)
                pending.append(parent)
    return result


def _descendants(label_id, graph):
    children = defaultdict(set)
    for child, parents in graph.items():
        for parent in parents:
            children[parent].add(child)
    result, pending = {label_id}, [label_id]
    while pending:
        for child in children.get(pending.pop(), ()):
            if child not in result:
                result.add(child)
                pending.append(child)
    return result


class AnalyticsService:
    """Centralizes TimeTrack analysis and retains tree identity in every subtotal."""

    @classmethod
    def analyze(cls, user, *, scale, anchor, context_type='', context_id=None, tree_node_id=None, metric_ids=()):
        start, end = period_bounds(scale, anchor)
        entries = list(TimeEntry.objects.filter(user=user, occurred_on__gte=start, occurred_on__lt=end)
                       .prefetch_related('labels', 'concepts'))
        records = list(Record.objects.filter(user=user, occurred_on__gte=start, occurred_on__lt=end)
                       .prefetch_related('labels'))
        concepts = list(Concept.objects.filter(owner=user).prefetch_related('labels'))
        concept_label_ids = {item.pk: set(item.labels.values_list('id', flat=True)) for item in concepts}
        trees = list(LabelTree.objects.filter(owner=user).prefetch_related('relations'))
        visible_label_ids = set(Label.objects.filter(
            Q(owner=user) | Q(board_links__board__user=user) | Q(board_links__board__members=user)
        ).values_list('id', flat=True).distinct())
        tree_ids = [tree.pk for tree in trees]
        graphs, tree_nodes = _tree_maps(tree_ids, visible_label_ids)

        def direct_labels(entry):
            return {label.pk for label in entry.labels.all() if label.pk in visible_label_ids}
        context_labels = set()
        selected_tree = None
        selected_label = None
        selected_concept = None
        if context_type == 'tree' and context_id:
            selected_tree = next((tree for tree in trees if tree.pk == context_id), None)
            if selected_tree is None:
                raise ValueError('Tree não encontrada.')
        elif context_type == 'label' and context_id:
            selected_label = Label.objects.filter(pk=context_id, pk__in=visible_label_ids).first()
            if selected_label is None:
                raise ValueError('Etiqueta não encontrada ou indisponível.')
        elif context_type == 'concept' and context_id:
            selected_concept = next((item for item in concepts if item.pk == context_id), None)
            if selected_concept is None:
                raise ValueError('Concept não encontrado.')
        if selected_tree and tree_node_id and tree_node_id not in tree_nodes[selected_tree.pk]:
            raise ValueError('Nó não pertence a esta Tree.')
        if selected_tree and tree_node_id:
            allowed = _descendants(tree_node_id, graphs[selected_tree.pk])
            context_labels.update(allowed)
        elif selected_tree:
            context_labels.update(tree_nodes[selected_tree.pk])
        elif selected_label:
            context_labels.add(selected_label.pk)
            for graph in graphs.values():
                context_labels.update(_descendants(selected_label.pk, graph))
        elif selected_concept:
            context_labels.update(concept_label_ids[selected_concept.pk] & visible_label_ids)
            for label_id in tuple(context_labels):
                for graph in graphs.values():
                    context_labels.update(_descendants(label_id, graph))

        def entry_matches(entry):
            direct = direct_labels(entry)
            if selected_concept and selected_concept.pk not in {item.pk for item in entry.concepts.all()}:
                effective = direct | cls.effective_ids(direct, graphs)
                if not (effective & concept_label_ids[selected_concept.pk]):
                    return False
            if selected_label and selected_label.pk not in direct and selected_label.pk not in cls.effective_ids(direct, graphs):
                return False
            if selected_tree:
                if tree_node_id:
                    if not (direct & _descendants(tree_node_id, graphs[selected_tree.pk])):
                        return False
                elif not (direct & tree_nodes[selected_tree.pk]):
                    return False
            return True

        contextual_entries = [entry for entry in entries if entry_matches(entry)]
        if context_type in ('label', 'concept'):
            record_labels = context_labels
            if context_type == 'label':
                record_labels |= cls.effective_ids({selected_label.pk}, graphs)
            records = [record for record in records if (
                ({label.pk for label in record.labels.all()} | cls.effective_ids(
                    {label.pk for label in record.labels.all()}, graphs,
                )) & record_labels
            )]
        elif selected_tree:
            records = [record for record in records if {label.pk for label in record.labels.all()} & context_labels]
        # The overview includes every Record in the selected range. Context
        # filters above use matching Labels; Records never contribute time.

        bucket_ids = bucket_starts(start, end, scale)
        time_by_bucket = defaultdict(int)
        frequency_by_bucket = defaultdict(int)
        entry_ids_by_bucket = defaultdict(list)
        active_days = set()
        global_seconds = 0
        for entry in contextual_entries:
            seconds = entry.current_duration_seconds(timezone.now()) if entry.status == TimeEntry.Status.RUNNING else entry.duration_seconds
            global_seconds += seconds
            key = bucket_key(entry.occurred_on, scale)
            time_by_bucket[key] += seconds
            frequency_by_bucket[key] += 1
            entry_ids_by_bucket[key].append(entry.pk)
            active_days.add(entry.occurred_on)

        concept_totals = defaultdict(int)
        label_totals = defaultdict(int)
        tree_totals = defaultdict(lambda: defaultdict(int))
        tree_seconds = defaultdict(int)
        tree_entry_ids = defaultdict(set)
        entry_ids_by_concept = defaultdict(list)
        entry_ids_by_label = defaultdict(list)
        entry_ids_by_tree_node = defaultdict(lambda: defaultdict(list))
        for entry in contextual_entries:
            direct = direct_labels(entry)
            seconds = entry.current_duration_seconds(timezone.now()) if entry.status == TimeEntry.Status.RUNNING else entry.duration_seconds
            label_ids = direct | cls.effective_ids(direct, graphs)
            for label_id in direct:
                label_totals[label_id] += seconds
                entry_ids_by_label[label_id].append(entry.pk)
            concept_ids = {item.pk for item in entry.concepts.all()}
            concept_ids.update(item.pk for item in concepts if concept_label_ids[item.pk] & label_ids)
            for concept_id in concept_ids:
                concept_totals[concept_id] += seconds
                entry_ids_by_concept[concept_id].append(entry.pk)
            for tree in trees:
                if selected_tree and tree.pk != selected_tree.pk:
                    continue
                membership = set()
                for label_id in direct:
                    if label_id in tree_nodes[tree.pk]:
                        membership.add(label_id)
                        membership.update(_ancestors(label_id, graphs[tree.pk]))
                if direct & tree_nodes[tree.pk]:
                    tree_seconds[tree.pk] += seconds
                    tree_entry_ids[tree.pk].add(entry.pk)
                if selected_tree and tree_node_id:
                    membership &= _descendants(tree_node_id, graphs[tree.pk])
                for node_id in membership:
                    tree_totals[tree.pk][node_id] += seconds
                    entry_ids_by_tree_node[tree.pk][node_id].append(entry.pk)

        tree_label_ids = set().union(*tree_nodes.values()) if tree_nodes else set()
        labels_by_id = {item.pk: item for item in Label.objects.filter(pk__in=set(label_totals) | tree_label_ids)}
        concept_names_by_label = defaultdict(list)
        for concept in concepts:
            for label_id in concept_label_ids[concept.pk]:
                concept_names_by_label[label_id].append(concept.name)
        trees_data = []
        for tree in trees:
            if selected_tree and selected_tree.pk != tree.pk:
                continue
            node_data = []
            for node_id, seconds in tree_totals[tree.pk].items():
                label = labels_by_id.get(node_id)
                if label:
                    children = sorted(child for child, parents in graphs[tree.pk].items() if node_id in parents)
                    node_data.append({'id': node_id, 'name': label.name, 'seconds': seconds,
                                      'entryIds': sorted(set(entry_ids_by_tree_node[tree.pk][node_id])),
                                      'children': children})
            node_ids = {node['id'] for node in node_data}
            for node in node_data:
                node['children'] = [child for child in node['children'] if child in node_ids]
            trees_data.append({'id': tree.pk, 'name': tree.name, 'seconds': tree_seconds[tree.pk],
                               'entryIds': sorted(tree_entry_ids[tree.pk]),
                               'nodes': sorted(node_data, key=lambda x: (x['name'].casefold(), x['id']))})

        metrics = list(Metric.objects.filter(owner=user).prefetch_related('concepts', 'labels'))
        metric_label_ids = {metric.pk: set(metric.labels.values_list('id', flat=True)) for metric in metrics}
        metric_concept_ids = {metric.pk: set(metric.concepts.values_list('id', flat=True)) for metric in metrics}
        if metric_ids:
            selected_ids = set(metric_ids)
            metrics = [metric for metric in metrics if metric.pk in selected_ids]
        if selected_tree:
            eligible_labels = context_labels if tree_node_id else tree_nodes[selected_tree.pk]
            metrics = [metric for metric in metrics if metric_label_ids[metric.pk] & eligible_labels
                       or metric_concept_ids[metric.pk] & set(concept_totals)]
        elif selected_label:
            effective = context_labels | cls.effective_ids({selected_label.pk}, graphs) | {selected_label.pk}
            metrics = [metric for metric in metrics if metric_label_ids[metric.pk] & effective
                       or metric_concept_ids[metric.pk] & set(concept_totals)]
        elif selected_concept:
            metrics = [metric for metric in metrics if selected_concept.pk in metric_concept_ids[metric.pk]
                       or metric_label_ids[metric.pk] & context_labels]
        metric_ids_allowed = {metric.pk for metric in metrics}
        candidate_measurements = list(MetricMeasurement.objects.filter(
            metric_id__in=metric_ids_allowed, time_entry__user=user,
            measured_on__gte=start, measured_on__lt=end,
        ).select_related('metric', 'time_entry').order_by('measured_on', 'created_at', 'id'))
        candidate_entry_ids = {item.time_entry_id for item in candidate_measurements}
        matching_entry_ids = {entry.pk for entry in TimeEntry.objects.filter(user=user, pk__in=candidate_entry_ids)
                              .prefetch_related('labels', 'concepts') if entry_matches(entry)}
        measurements = [item for item in candidate_measurements if item.time_entry_id in matching_entry_ids]
        measurement_data = []
        metric_series = []
        for metric in metrics:
            points = [m for m in measurements if m.metric_id == metric.pk]
            by_date = defaultdict(list)
            for measurement in points:
                by_date[bucket_key(measurement.measured_on, scale)].append(measurement)
            metric_series.append({'id': metric.pk, 'name': metric.name, 'unit': metric.unit,
                                  'points': [{'period': period, 'value': str(group[-1].value),
                                              'measurementIds': [m.pk for m in group],
                                              'entryIds': sorted({m.time_entry_id for m in group}),
                                              'timeInvestedSeconds': time_by_bucket[period],
                                              'measurementSessionSeconds': sum(
                                                  m.time_entry.current_duration_seconds(timezone.now())
                                                  if m.time_entry.status == TimeEntry.Status.RUNNING else m.time_entry.duration_seconds
                                                  for m in {item.time_entry_id: item for item in group}.values()
                                              )}
                                             for period, group in sorted(by_date.items())]})
            for measurement in points:
                measurement_data.append({'id': measurement.pk, 'metricId': metric.pk, 'metric': metric.name,
                                         'unit': metric.unit, 'value': str(measurement.value),
                                         'measuredOn': measurement.measured_on.isoformat(),
                                         'entryId': measurement.time_entry_id,
                                         'entryDescription': measurement.time_entry.description})

        sessions_data = [{'id': entry.pk, 'description': entry.description, 'occurredOn': entry.occurred_on.isoformat(),
                          'durationSeconds': entry.current_duration_seconds(timezone.now()) if entry.status == TimeEntry.Status.RUNNING else entry.duration_seconds,
                          'status': entry.status, 'labels': [{'id': l.pk, 'name': l.name} for l in entry.labels.all()
                                                             if l.pk in visible_label_ids],
                          'detailUrl': f'/timetrack/sessoes/{entry.pk}/detalhe/modal/'} for entry in contextual_entries]
        records_data = [{'id': record.pk, 'content': record.content, 'occurredOn': record.occurred_on.isoformat(),
                         'labels': [{'id': l.pk, 'name': l.name} for l in record.labels.all() if l.pk in visible_label_ids],
                         'detailUrl': f'/timetrack/registros/{record.pk}/detalhe/modal/'} for record in records]
        return {
            'scale': scale, 'start': start.isoformat(), 'end': (end - timedelta(days=1)).isoformat(),
            'context': {'type': context_type or 'overview', 'id': context_id, 'treeId': selected_tree.pk if selected_tree else None,
                        'treeNodeId': tree_node_id, 'name': selected_tree.name if selected_tree else selected_label.name if selected_label else selected_concept.name if selected_concept else ''},
            'summary': {'totalSeconds': global_seconds, 'sessionCount': len(contextual_entries),
                        'activeDays': len(active_days), 'recordCount': len(records),
                        'measurementCount': len(measurement_data)},
            'timeline': [{'period': period, 'seconds': time_by_bucket[period], 'sessionCount': frequency_by_bucket[period],
                          'entryIds': sorted(set(entry_ids_by_bucket[period]))}
                         for period in bucket_ids],
            'concepts': [{'id': item.pk, 'name': item.name, 'seconds': concept_totals[item.pk],
                          'entryIds': sorted(set(entry_ids_by_concept[item.pk]))}
                         for item in concepts if item.pk in concept_totals],
            'labels': [{'id': label_id, 'name': label.name, 'seconds': seconds,
                        'entryIds': sorted(set(entry_ids_by_label[label_id])),
                        'concepts': sorted(concept_names_by_label[label_id], key=str.casefold)}
                       for label_id, seconds in label_totals.items() if (label := labels_by_id.get(label_id))],
            'trees': trees_data, 'metrics': metric_series,
            'contextOptions': {
                'concepts': [{'id': item.pk, 'name': item.name} for item in concepts],
                'labels': [{'id': item.pk, 'name': item.name} for item in Label.objects.filter(pk__in=visible_label_ids)],
                'trees': [{'id': item.pk, 'name': item.name} for item in trees],
            },
            'metricOptions': [{'id': metric.pk, 'name': metric.name, 'unit': metric.unit} for metric in Metric.objects.filter(owner=user)],
            'sessions': sessions_data, 'measurements': measurement_data, 'records': records_data,
        }

    @staticmethod
    def effective_ids(direct_ids, graphs):
        result = set()
        for graph in graphs.values():
            for label_id in direct_ids:
                result.update(_ancestors(label_id, graph))
        return result

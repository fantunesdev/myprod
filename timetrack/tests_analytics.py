from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse

from common.models import Label
from timetrack.models import Concept, LabelTree, LabelTreeRelation, Metric, MetricMeasurement, Record, TimeEntry


class AnalyticsTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(username='analytics', password='pass')
        self.other = get_user_model().objects.create_user(username='analytics-other', password='pass')
        self.client.force_login(self.user)
        self.anchor = date(2026, 12, 9)
        self.instrument = LabelTree.objects.create(owner=self.user, name='Instrumentos')
        self.repertoire = LabelTree.objects.create(owner=self.user, name='Repertório')
        self.instrument_root = Label.objects.create(owner=self.user, name='Instrumento')
        self.bass = Label.objects.create(owner=self.user, name='Baixo')
        self.double = Label.objects.create(owner=self.user, name='Double Thumb')
        self.guitar = Label.objects.create(owner=self.user, name='Guitarra')
        self.repertoire_root = Label.objects.create(owner=self.user, name='Repertório')
        self.take = Label.objects.create(owner=self.user, name='Take the Time')
        self.pull = Label.objects.create(owner=self.user, name='Pull Me Under')
        for tree, child, parent in [
            (self.instrument, self.bass, self.instrument_root),
            (self.instrument, self.double, self.bass),
            (self.instrument, self.guitar, self.instrument_root),
            (self.repertoire, self.take, self.repertoire_root),
            (self.repertoire, self.pull, self.repertoire_root),
        ]:
            LabelTreeRelation.objects.create(tree=tree, source_label=child, related_label=parent)
        self.a = self.entry('A', 3600, [self.bass, self.take])
        self.b = self.entry('B', 3600, [self.double, self.take])
        self.c = self.entry('C', 7200, [self.guitar, self.pull])

    def entry(self, description, seconds, labels, *, day=None, user=None):
        item = TimeEntry.objects.create(user=user or self.user, description=description,
                                        occurred_on=day or self.anchor, duration_seconds=seconds)
        item.labels.add(*labels)
        return item

    def analysis(self, **params):
        query = {'scale': 'week', 'date': self.anchor.isoformat(), **params}
        return self.client.get(reverse('timetrack:analytics_api'), query)

    def test_global_total_counts_each_session_once_and_trees_keep_separate_subtotals(self):
        response = self.analysis()
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['summary']['totalSeconds'], 14400)
        self.assertEqual(data['summary']['sessionCount'], 3)
        trees = {tree['id']: {node['name']: node['seconds'] for node in tree['nodes']} for tree in data['trees']}
        self.assertEqual(trees[self.instrument.pk]['Baixo'], 7200)
        self.assertEqual(trees[self.instrument.pk]['Double Thumb'], 3600)
        self.assertEqual(trees[self.instrument.pk]['Guitarra'], 7200)
        self.assertEqual(trees[self.repertoire.pk]['Take the Time'], 7200)
        self.assertEqual(trees[self.repertoire.pk]['Pull Me Under'], 7200)
        self.assertEqual(trees[self.instrument.pk]['Instrumento'], 14400)
        self.assertEqual(trees[self.repertoire.pk]['Repertório'], 14400)
        instrument_tree = next(item for item in data['trees'] if item['id'] == self.instrument.pk)
        self.assertEqual(instrument_tree['seconds'], 14400)
        self.assertEqual(set(instrument_tree['entryIds']), {self.a.pk, self.b.pk, self.c.pk})

    def test_multiple_parents_count_session_in_each_branch_but_once_globally(self):
        parent_a = Label.objects.create(owner=self.user, name='Parent A')
        parent_b = Label.objects.create(owner=self.user, name='Parent B')
        shared = Label.objects.create(owner=self.user, name='Shared')
        LabelTreeRelation.objects.create(tree=self.instrument, source_label=shared, related_label=parent_a)
        LabelTreeRelation.objects.create(tree=self.instrument, source_label=shared, related_label=parent_b)
        self.entry('Shared path', 900, [shared])
        data = self.analysis().json()
        tree = next(item for item in data['trees'] if item['id'] == self.instrument.pk)
        totals = {node['name']: node['seconds'] for node in tree['nodes']}
        self.assertEqual(totals['Parent A'], 900)
        self.assertEqual(totals['Parent B'], 900)
        self.assertEqual(data['summary']['totalSeconds'], 15300)

    def test_contextual_tree_drilldown_returns_descendants_and_sessions(self):
        response = self.analysis(context='tree', context_id=self.instrument.pk, node_id=self.bass.pk)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['summary']['totalSeconds'], 7200)
        self.assertEqual({item['id'] for item in data['sessions']}, {self.a.pk, self.b.pk})
        tree = data['trees'][0]
        names = {node['name'] for node in tree['nodes']}
        self.assertEqual(names, {'Baixo', 'Double Thumb'})

    def test_direct_concepts_and_label_related_records_are_available(self):
        concept = Concept.objects.create(owner=self.user, name='Técnica')
        concept.labels.add(self.bass)
        direct = self.entry('Concept-only', 600, [])
        direct.concepts.add(concept)
        record = Record.objects.create(user=self.user, content='Nota sobre double thumb', occurred_on=self.anchor)
        record.labels.add(self.double)
        response = self.analysis(context='concept', context_id=concept.pk)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['summary']['totalSeconds'], 7800)
        self.assertIn(record.pk, {item['id'] for item in data['records']})
        self.assertIn(direct.pk, {item['id'] for item in data['sessions']})

    def test_metric_series_units_comparison_and_time_invested_link(self):
        metric_a = Metric.objects.create(owner=self.user, name='Velocidade', unit='BPM')
        metric_b = Metric.objects.create(owner=self.user, name='Precisão', unit='%')
        metric_a.labels.add(self.bass)
        metric_b.labels.add(self.bass)
        MetricMeasurement.objects.create(metric=metric_a, time_entry=self.a, value=Decimal('100'), measured_on=self.anchor)
        MetricMeasurement.objects.create(metric=metric_a, time_entry=self.b, value=Decimal('110'), measured_on=self.anchor)
        MetricMeasurement.objects.create(metric=metric_b, time_entry=self.a, value=Decimal('95'), measured_on=self.anchor)
        response = self.analysis(context='tree', context_id=self.instrument.pk, metrics=f'{metric_a.pk},{metric_b.pk}')
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual({metric['unit'] for metric in data['metrics']}, {'BPM', '%'})
        bpm = next(item for item in data['metrics'] if item['id'] == metric_a.pk)
        self.assertEqual(bpm['points'][0]['measurementIds'].__len__(), 2)
        self.assertEqual(bpm['points'][0]['timeInvestedSeconds'], 14400)
        self.assertEqual(bpm['points'][0]['measurementSessionSeconds'], 7200)
        self.assertEqual(data['summary']['totalSeconds'], 14400)

    def test_measurement_correction_is_explicit_and_history_date_is_independent(self):
        metric = Metric.objects.create(owner=self.user, name='Progress', unit='points')
        metric.labels.add(self.bass)
        measurement = MetricMeasurement.objects.create(metric=metric, time_entry=self.a,
                                                       value=Decimal('1'), measured_on=self.anchor)
        url = reverse('timetrack:measurement_api', args=[measurement.pk])
        moved_date = date(2026, 12, 8)
        response = self.client.post(url, {'action': 'update', 'value': '2.5', 'measured_on': moved_date.isoformat()})
        self.assertEqual(response.status_code, 200)
        measurement.refresh_from_db()
        self.a.refresh_from_db()
        self.assertEqual(measurement.value, Decimal('2.500000'))
        self.assertEqual(measurement.measured_on, moved_date)
        self.assertEqual(self.a.occurred_on, self.anchor)
        moved_series = self.analysis(context='tree', context_id=self.instrument.pk,
                                     metrics=str(metric.pk)).json()['metrics'][0]
        moved_point = next(point for point in moved_series['points'] if point['period'] == moved_date.isoformat())
        self.assertEqual(moved_point['timeInvestedSeconds'], 0)
        self.assertEqual(moved_point['measurementSessionSeconds'], 3600)
        self.assertEqual(self.client.post(url, {'action': 'delete'}).status_code, 200)
        self.assertFalse(MetricMeasurement.objects.filter(pk=measurement.pk).exists())

    def test_user_isolation_for_analysis_and_measurement_mutation(self):
        private_label = Label.objects.create(owner=self.other, name='Private')
        private_entry = self.entry('Private session', 1000, [private_label], user=self.other)
        private_metric = Metric.objects.create(owner=self.other, name='Private metric', unit='x')
        measurement = MetricMeasurement.objects.create(metric=private_metric, time_entry=private_entry,
                                                       value=Decimal('1'), measured_on=self.anchor)
        data = self.analysis().json()
        self.assertEqual(data['summary']['totalSeconds'], 14400)
        self.assertNotIn('Private', str(data))
        response = self.client.post(reverse('timetrack:measurement_api', args=[measurement.pk]),
                                    {'action': 'delete'})
        self.assertEqual(response.status_code, 404)

    def test_analysis_page_is_routed_and_empty_periods_have_zero_totals(self):
        response = self.client.get(reverse('timetrack:analytics_page'), {
            'context': 'tree', 'context_id': str(self.instrument.pk), 'node_id': str(self.bass.pk),
            'scale': 'month', 'date': self.anchor.isoformat(),
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['page_data']['contextType'], 'tree')
        self.assertEqual(response.context['page_data']['nodeId'], str(self.bass.pk))
        self.assertEqual(response.context['page_data']['scale'], 'month')
        empty = self.analysis(date='2020-01-01').json()
        self.assertEqual(empty['summary']['totalSeconds'], 0)
        self.assertTrue(all(item['seconds'] == 0 and item['sessionCount'] == 0 for item in empty['timeline']))

    def test_month_and_year_scales_return_civil_periods_and_bucketed_series(self):
        monthly = self.client.get(reverse('timetrack:analytics_api'), {
            'scale': 'month', 'date': self.anchor.isoformat(),
        }).json()
        yearly = self.client.get(reverse('timetrack:analytics_api'), {
            'scale': 'year', 'date': self.anchor.isoformat(),
        }).json()
        self.assertEqual((monthly['start'], monthly['end']), ('2026-12-01', '2026-12-31'))
        self.assertEqual((yearly['start'], yearly['end']), ('2026-01-01', '2026-12-31'))
        self.assertEqual(len(monthly['timeline']), 31)
        self.assertEqual(len(yearly['timeline']), 12)

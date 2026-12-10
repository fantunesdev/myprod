from collections import defaultdict
from datetime import date, timedelta

from django.conf import settings
from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import Http404, JsonResponse
from django.shortcuts import render
from django.urls import reverse
from django.utils import timezone
from django.views import View

from timetrack.formatting import format_duration, notes_for_display
from timetrack.models import TimeEntry
from timetrack.services import ClassificationService, RecordService, TimeEntryService


class WeeklyOverviewView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request, year=None, week=None):
        today = timezone.localdate()
        current_year, current_week, _ = today.isocalendar()
        year = current_year if year is None else year
        week = current_week if week is None else week
        try:
            week_start = date.fromisocalendar(year, week, 1)
        except ValueError as error:
            raise Http404 from error
        week_end = week_start + timedelta(days=7)
        entries = list(TimeEntryService.get_queryset(request.user).filter(
            occurred_on__gte=week_start, occurred_on__lt=week_end,
        ))
        records = RecordService.get_queryset(request.user).filter(
            occurred_on__gte=week_start, occurred_on__lt=week_end,
        )
        now, rows, total_seconds = timezone.now(), [], 0
        label_totals, concept_totals = defaultdict(int), defaultdict(int)
        for entry in entries:
            seconds = entry.current_duration_seconds(now)
            total_seconds += seconds
            effective_labels = ClassificationService.effective_labels(entry)
            effective_concepts = ClassificationService.effective_concepts(entry)
            rows.append({
                'entry': entry, 'duration_seconds': seconds, 'duration_label': format_duration(seconds),
                'effective_labels': sorted(effective_labels, key=lambda item: (item.name.casefold(), item.pk)),
                'effective_concepts': sorted(effective_concepts, key=lambda item: (item.name.casefold(), item.pk)),
            })
            for label in effective_labels:
                label_totals[label] += seconds
            for concept in effective_concepts:
                concept_totals[concept] += seconds
        ordered_labels = sorted(label_totals.items(), key=lambda item: (-item[1], item[0].name.casefold()))
        ordered_concepts = sorted(concept_totals.items(), key=lambda item: (-item[1], item[0].name.casefold()))
        grouping = 'labels' if request.GET.get('agrupar') == 'etiquetas' else 'concepts'
        selected_items = ordered_concepts if grouping == 'concepts' else ordered_labels
        selected_totals = [
            {'name': item.name, 'pk': item.pk, 'seconds': seconds, 'duration_label': format_duration(seconds)}
            for item, seconds in selected_items
        ]
        previous_week, next_week = week_start - timedelta(days=7), week_start + timedelta(days=7)
        running_entry = TimeEntryService.get_queryset(request.user).filter(status=TimeEntry.Status.RUNNING).first()
        timer_data = None
        if running_entry:
            timer_data = {
                'id': running_entry.pk,
                'description': running_entry.description,
                'status': running_entry.status,
                'durationSeconds': running_entry.duration_seconds,
                'timerStartedAt': running_entry.timer_started_at.isoformat(),
                'actions': {
                    'pause': reverse('timetrack:timer_action', args=[running_entry.pk, 'pausar']),
                    'resume': reverse('timetrack:timer_action', args=[running_entry.pk, 'retomar']),
                    'finish': reverse('timetrack:timer_action', args=[running_entry.pk, 'finalizar']),
                },
            }
        grouping_parameter = 'conceitos' if grouping == 'concepts' else 'etiquetas'
        previous_url = reverse('timetrack:week', args=[previous_week.isocalendar().year, previous_week.isocalendar().week])
        next_url = reverse('timetrack:week', args=[next_week.isocalendar().year, next_week.isocalendar().week])
        grouping_query = f'?agrupar={grouping_parameter}'
        page_data = {
            'week': {
                'start': week_start.isoformat(),
                'end': (week_end - timedelta(days=1)).isoformat(),
                'year': year,
                'number': week,
                'previousUrl': f'{previous_url}{grouping_query}',
                'currentUrl': f"{reverse('timetrack:week_current')}{grouping_query}",
                'selfUrl': f"{reverse('timetrack:week', args=[year, week])}{grouping_query}",
                'nextUrl': f'{next_url}{grouping_query}',
            },
            'grouping': grouping,
            'timer': timer_data,
            'totalSeconds': total_seconds,
            'totalLabel': format_duration(total_seconds),
            'sessionCount': len(rows),
            'selectedTotals': [
                {'id': item.pk, 'name': item.name, 'seconds': seconds, 'durationLabel': format_duration(seconds)}
                for item, seconds in selected_items
            ],
            'entries': [
                {
                    'id': row['entry'].pk,
                    'occurredOn': row['entry'].occurred_on.isoformat(),
                    'description': row['entry'].description,
                    'notes': notes_for_display(row['entry'].notes),
                    'status': row['entry'].status,
                    'durationSeconds': row['duration_seconds'],
                    'durationLabel': row['duration_label'],
                    'labels': [{'id': label.pk, 'name': label.name} for label in row['effective_labels']],
                    'concepts': [{'id': concept.pk, 'name': concept.name} for concept in row['effective_concepts']],
                    'urls': {
                        'detail': reverse('timetrack:session_modal_detail', args=[row['entry'].pk]),
                        'edit': reverse('timetrack:session_edit_modal', args=[row['entry'].pk]),
                        'duplicate': reverse('timetrack:session_duplicate', args=[row['entry'].pk]),
                        'resume': reverse('timetrack:timer_action', args=[row['entry'].pk, 'retomar']),
                        'finish': reverse('timetrack:timer_action', args=[row['entry'].pk, 'finalizar']),
                    },
                }
                for row in rows
            ],
            'records': [
                {
                    'id': record.pk,
                    'occurredOn': record.occurred_on.isoformat(),
                    'content': record.content,
                    'urls': {
                        'detail': reverse('timetrack:record_modal_detail', args=[record.pk]),
                        'edit': reverse('timetrack:record_modal_edit', args=[record.pk]),
                    },
                }
                for record in records
            ],
            'messages': [{'text': str(message), 'tags': str(message.tags)} for message in request._messages]
            if hasattr(request, '_messages') else [],
            'urls': {
                'analytics': reverse('timetrack:analytics_page'),
                'concepts': reverse('timetrack:concept_list'),
                'trees': reverse('timetrack:tree_list'),
                'labels': reverse('timetrack:label_list'),
                'labelActivities': reverse('timetrack:label_activities_page'),
                'quickSession': reverse('timetrack:session_quick_create'),
                'newRecord': reverse('timetrack:record_modal_create'),
                'classificationApi': reverse('timetrack:classification_api'),
            },
        }
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return JsonResponse(page_data)
        return render(request, 'timetrack/week/overview.html', {
            'entries': rows, 'week_start': week_start, 'week_end': week_end - timedelta(days=1),
            'records': records,
            'iso_year': year, 'iso_week': week,
            'previous_year': previous_week.isocalendar().year, 'previous_week': previous_week.isocalendar().week,
            'next_year': next_week.isocalendar().year, 'next_week': next_week.isocalendar().week,
            'total_seconds': total_seconds, 'total_label': format_duration(total_seconds),
            'label_totals': [
                {
                    'label': label,
                    'seconds': seconds,
                    'hours': round(seconds / 3600, 2),
                    'duration_label': format_duration(seconds),
                }
                for label, seconds in ordered_labels
            ],
            'chart_labels': [item.name for item, _ in (ordered_concepts if grouping == 'concepts' else ordered_labels)],
            'chart_hours': [round(seconds / 3600, 2) for _, seconds in (ordered_concepts if grouping == 'concepts' else ordered_labels)],
            'concept_totals': [
                {'concept': concept, 'seconds': seconds, 'duration_label': format_duration(seconds)}
                for concept, seconds in ordered_concepts
            ],
            'chart_concept_names': [concept.name for concept, _ in ordered_concepts],
            'chart_concept_hours': [round(seconds / 3600, 2) for _, seconds in ordered_concepts],
            'grouping': grouping,
            'selected_totals': selected_totals,
            'running_entry': running_entry,
            'timer_data': timer_data,
            'vite_dev_server': settings.VITE_DEV_SERVER,
            'vite_dev_server_url': settings.VITE_DEV_SERVER_URL,
            'page_data': page_data,
        })

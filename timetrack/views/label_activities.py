from django.contrib.auth.mixins import LoginRequiredMixin
from django.core.paginator import Paginator
from django.db.models import Count, Sum
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, render
from django.urls import reverse
from django.utils import timezone
from django.views import View

from common.models import Label
from timetrack.formatting import format_duration, notes_for_display
from timetrack.models import TimeEntry
from timetrack.services import ClassificationService, LabelService


class LabelActivitiesPageView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request):
        return render(request, 'timetrack/label_activities/page.html', {
            'page_data': {
                'kind': 'label-activities',
                'apiUrl': reverse('timetrack:label_activities_api'),
                'selectedLabelId': request.GET.get('label', ''),
                'urls': {
                    'week': reverse('timetrack:week_current'),
                    'analytics': reverse('timetrack:analytics_page'),
                    'labels': reverse('timetrack:label_list'),
                    'trees': reverse('timetrack:tree_list'),
                    'sessionDetail': '/timetrack/sessoes/{id}/detalhe/modal/',
                    'sessionEdit': '/timetrack/sessoes/{id}/editar/modal/',
                    'sessionDuplicate': '/timetrack/sessoes/{id}/duplicar/',
                    'labelAnalytics': f'{reverse("timetrack:analytics_page")}?context=label&context_id={{id}}',
                },
            },
        })


class LabelActivitiesAPIView(LoginRequiredMixin, View):
    login_url = '/login/'
    page_size = 40

    def get(self, request):
        visible_labels = LabelService.get_queryset(request.user)
        visible_ids = visible_labels.values('pk')
        usage_rows = TimeEntry.objects.filter(user=request.user, labels__in=visible_labels).values(
            'labels__pk',
        ).annotate(
            session_count=Count('pk', distinct=True),
            duration_seconds=Sum('duration_seconds'),
        )
        usage = {
            row['labels__pk']: (row['session_count'], row['duration_seconds'] or 0)
            for row in usage_rows
        }
        labels = [{
            'id': label.pk,
            'name': label.name,
            'sessionCount': usage.get(label.pk, (0, 0))[0],
            'durationSeconds': usage.get(label.pk, (0, 0))[1],
        } for label in Label.objects.filter(pk__in=visible_ids).order_by('name', 'id')]

        raw_label_id = request.GET.get('label_id', '').strip()
        if not raw_label_id:
            return JsonResponse({'labels': labels, 'selectedLabel': None, 'entries': []})
        try:
            label_id = int(raw_label_id)
            page_number = int(request.GET.get('page', '1'))
        except ValueError:
            return JsonResponse({'error': 'Filtro inválido.'}, status=400)
        selected_label = get_object_or_404(visible_labels, pk=label_id)
        entries = TimeEntry.objects.filter(
            user=request.user, labels=selected_label,
        ).order_by('-occurred_on', '-created_at', '-id')
        page = Paginator(entries, self.page_size).get_page(page_number)
        now = timezone.now()
        rows = []
        for entry in page.object_list.prefetch_related('labels', 'concepts'):
            rows.append({
                'id': entry.pk,
                'occurredOn': entry.occurred_on.isoformat(),
                'description': entry.description,
                'notes': notes_for_display(entry.notes),
                'durationSeconds': entry.current_duration_seconds(now),
                'durationLabel': format_duration(entry.current_duration_seconds(now)),
                'status': entry.status,
                'labels': [{'id': item.pk, 'name': item.name} for item in entry.labels.all()],
                'concepts': [
                    {'id': item.pk, 'name': item.name}
                    for item in ClassificationService.effective_concepts(entry)
                ],
                'urls': {
                    'detail': reverse('timetrack:session_modal_detail', args=[entry.pk]),
                    'edit': reverse('timetrack:session_edit_modal', args=[entry.pk]),
                    'duplicate': reverse('timetrack:session_duplicate', args=[entry.pk]),
                },
            })
        count, seconds = usage.get(selected_label.pk, (0, 0))
        return JsonResponse({
            'labels': labels,
            'selectedLabel': {
                'id': selected_label.pk,
                'name': selected_label.name,
                'sessionCount': count,
                'durationSeconds': seconds,
                'analyticsUrl': f'{reverse("timetrack:analytics_page")}?context=label&context_id={selected_label.pk}',
            },
            'entries': rows,
            'pagination': {
                'page': page.number,
                'pages': page.paginator.num_pages,
                'total': page.paginator.count,
                'hasPrevious': page.has_previous(),
                'hasNext': page.has_next(),
                'previousPage': page.previous_page_number() if page.has_previous() else None,
                'nextPage': page.next_page_number() if page.has_next() else None,
            },
        })

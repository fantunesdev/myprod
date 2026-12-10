from datetime import date
from django import forms
from django.core.exceptions import ValidationError
from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, render
from django.urls import reverse
from django.utils import timezone
from django.views import View

from timetrack.models import MetricMeasurement
from timetrack.services.analytics import AnalyticsService


class AnalyticsPageView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request):
        scale = request.GET.get('scale', 'week')
        if scale not in {'week', 'month', 'year'}:
            scale = 'week'
        try:
            anchor = date.fromisoformat(request.GET.get('date') or timezone.localdate().isoformat())
        except ValueError:
            anchor = timezone.localdate()
        context_type = request.GET.get('context', '')
        if context_type not in {'', 'tree', 'label', 'concept'}:
            context_type = ''
        return render(request, 'timetrack/analytics/page.html', {
            'page_data': {'kind': 'analytics', 'apiUrl': reverse('timetrack:analytics_api'),
                          'weekUrl': reverse('timetrack:week_current'), 'scale': scale,
                          'labelActivitiesUrl': reverse('timetrack:label_activities_page'),
                          'date': anchor.isoformat(), 'contextType': context_type,
                          'contextId': request.GET.get('context_id', ''),
                          'nodeId': request.GET.get('node_id', ''),
                          'metricIds': [item for item in request.GET.get('metrics', '').split(',') if item]},
        })


class AnalyticsAPIView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request):
        scale = request.GET.get('scale', 'week')
        if scale not in {'week', 'month', 'year'}:
            return JsonResponse({'error': 'Escala inválida.'}, status=400)
        try:
            anchor = date.fromisoformat(request.GET.get('date') or timezone.localdate().isoformat())
            context_id = int(request.GET['context_id']) if request.GET.get('context_id') else None
            tree_node_id = int(request.GET['node_id']) if request.GET.get('node_id') else None
            metric_ids = [int(value) for value in request.GET.get('metrics', '').split(',') if value]
        except (TypeError, ValueError):
            return JsonResponse({'error': 'Filtro inválido.'}, status=400)
        context_type = request.GET.get('context', '')
        if context_type not in {'', 'tree', 'label', 'concept'}:
            return JsonResponse({'error': 'Contexto inválido.'}, status=400)
        if (context_type and context_id is None) or (tree_node_id is not None and context_type != 'tree'):
            return JsonResponse({'error': 'Informe um contexto válido.'}, status=400)
        if tree_node_id is not None:
            context_type = 'tree'
        try:
            data = AnalyticsService.analyze(
                request.user, scale=scale, anchor=anchor, context_type=context_type,
                context_id=context_id, tree_node_id=tree_node_id, metric_ids=metric_ids,
            )
        except ValueError as error:
            return JsonResponse({'error': str(error)}, status=400)
        data['urls'] = {
            'analysis': reverse('timetrack:analytics_page'),
            'week': reverse('timetrack:week_current'),
            'measurement': reverse('timetrack:measurement_api', args=[0]).rsplit('0/', 1)[0],
            'sessionDetail': '/timetrack/sessoes/{id}/detalhe/modal/',
            'recordDetail': '/timetrack/registros/{id}/detalhe/modal/',
        }
        return JsonResponse(data)


class MeasurementAPIView(LoginRequiredMixin, View):
    login_url = '/login/'

    def post(self, request, pk):
        measurement = get_object_or_404(
            MetricMeasurement.objects.select_related('metric', 'time_entry'),
            pk=pk, metric__owner=request.user, time_entry__user=request.user,
        )
        action = request.POST.get('action')
        if action == 'delete':
            measurement.delete()
            return JsonResponse({'saved': True, 'deleted': True})
        if action != 'update':
            return JsonResponse({'error': 'Ação inválida.'}, status=400)
        try:
            value = forms.DecimalField(max_digits=18, decimal_places=6).clean(request.POST.get('value', ''))
            measured_on = forms.DateField().clean(request.POST.get('measured_on', ''))
        except ValidationError as error:
            return JsonResponse({'errors': error.messages}, status=400)
        # This is an explicit correction to this measurement. Session dates never
        # rewrite historical measurement dates implicitly.
        measurement.value = value
        measurement.measured_on = measured_on
        measurement.save(update_fields=['value', 'measured_on'])
        return JsonResponse({'saved': True, 'id': measurement.pk, 'value': str(measurement.value),
                             'measuredOn': measurement.measured_on.isoformat()})

from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import JsonResponse
from django.conf import settings
from django.views import View
from django.urls import reverse

from timetrack.forms import LabelForm
from common.models import Label
from timetrack.services import LabelService

from .base import TimeTrackModelFormView
from .classification import classification_page


class QuickLabelCreateView(LoginRequiredMixin, View):
    login_url = '/login/'

    def post(self, request):
        form = LabelForm(request.POST, user=request.user)
        if not form.is_valid():
            return JsonResponse({'errors': form.errors.get_json_data()}, status=400)
        label = LabelService.create(form, user=request.user)
        return JsonResponse({'id': label.pk, 'name': label.name}, status=201)


class LabelSearchView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request):
        query = request.GET.get('q', '').strip()
        if len(query) < 2:
            return JsonResponse({'results': []})
        labels = LabelService.get_queryset(request.user).filter(
            name__icontains=query,
        ).order_by('name', 'id')[:20]
        return JsonResponse({
            'results': [{'id': label.pk, 'name': label.name} for label in labels],
        })


class LabelView(TimeTrackModelFormView):
    model = Label
    service = LabelService
    template_names = {'list': 'timetrack/labels/list.html'}

    def render_action(self, request, action, context):
        if action == 'list':
            context['page_data'] = classification_page(request, 'labels')
            context['page_data'].update(
                apiUrl=reverse('timetrack:classification_api'),
                backUrl=reverse('timetrack:week_current'),
                weekUrl=reverse('timetrack:week_current'),
                openInModal=True,
            )
        context.update(vite_dev_server=settings.VITE_DEV_SERVER, vite_dev_server_url=settings.VITE_DEV_SERVER_URL)
        return super().render_action(request, action, context)

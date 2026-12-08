from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views import View

from timetrack.forms import RecordForm
from timetrack.models import Record
from timetrack.services import RecordService

from .base import TimeTrackModelFormView


class RecordView(TimeTrackModelFormView):
    form_uses_user = True
    model = Record
    service = RecordService
    form_class = RecordForm
    success_url = 'timetrack:record_list'
    template_names = {
        'list': 'timetrack/records/list.html', 'create': 'timetrack/records/form.html',
        'update': 'timetrack/records/form.html', 'detail': 'timetrack/records/detail.html',
        'delete': 'timetrack/records/confirm_delete.html',
    }
    page_titles = {'create': 'Novo registro', 'update': 'Editar registro'}
    form_descriptions = {'create': 'Este registro não precisa representar tempo investido.'}
    form_cancel_urls = {'create': 'timetrack:record_list', 'update': 'timetrack:record_list'}
    form_submit_labels = {'create': 'Salvar registro', 'update': 'Salvar registro'}


class RecordModalCreateView(LoginRequiredMixin, View):
    login_url = '/login/'
    template_name = 'timetrack/components/modal_form.html'

    def get_form(self, request):
        return RecordForm(
            request.POST if request.method == 'POST' else None,
            user=request.user,
            initial={'occurred_on': timezone.localdate()},
        )

    def get_context(self, form):
        return {
            'form': form,
            'form_action': reverse('timetrack:record_modal_create'),
            'card_title': 'Novo registro',
            'submit_label': 'Salvar registro',
        }

    def get(self, request):
        form = self.get_form(request)
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return JsonResponse(record_form_payload(form, reverse('timetrack:record_modal_create'), title='Novo registro'))
        return render(request, self.template_name, self.get_context(form))

    def post(self, request):
        form = self.get_form(request)
        if form.is_valid():
            record = RecordService.create(form, user=request.user)
            return JsonResponse({'saved': True, 'id': record.pk}, status=201)
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return JsonResponse({'saved': False, 'errors': record_form_errors(form)}, status=400)
        return render(request, self.template_name, self.get_context(form))


def record_form_errors(form):
    return {
        field: [error['message'] for error in errors]
        for field, errors in form.errors.get_json_data().items()
    }


def record_form_payload(form, form_action, *, title, delete_url=None):
    values = {}
    for name in ('content', 'occurred_on', 'labels'):
        value = form[name].value()
        if name == 'labels':
            values[name] = [str(item.pk if hasattr(item, 'pk') else item) for item in (value or [])]
        elif hasattr(value, 'isoformat'):
            values[name] = value.isoformat()
        else:
            values[name] = value or ''
    return {
        'kind': 'record-form',
        'title': title,
        'formAction': form_action,
        'deleteUrl': delete_url,
        'values': values,
        'labels': [{'id': label.pk, 'name': label.name} for label in form.fields['labels'].queryset],
    }


class RecordModalEditView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get_entry(self, request, pk):
        return get_object_or_404(RecordService.get_queryset(request.user), pk=pk)

    def get_form(self, request, entry):
        return RecordForm(
            request.POST if request.method == 'POST' else None,
            user=request.user,
            instance=entry,
        )

    def get(self, request, pk):
        entry = self.get_entry(request, pk)
        if request.headers.get('X-Requested-With') != 'XMLHttpRequest':
            return redirect('timetrack:record_update', pk=entry.pk)
        return JsonResponse(record_form_payload(
            self.get_form(request, entry),
            reverse('timetrack:record_edit_modal', args=[entry.pk]),
            title='Editar registro',
            delete_url=reverse('timetrack:record_delete_modal', args=[entry.pk]),
        ))

    def post(self, request, pk):
        entry = self.get_entry(request, pk)
        form = self.get_form(request, entry)
        if form.is_valid():
            RecordService.update(form, entry, user=request.user)
            return JsonResponse({'saved': True, 'id': entry.pk})
        return JsonResponse({'saved': False, 'errors': record_form_errors(form)}, status=400)


class RecordModalDetailView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request, pk):
        record = get_object_or_404(RecordService.get_queryset(request.user), pk=pk)
        if request.headers.get('X-Requested-With') != 'XMLHttpRequest':
            return redirect('timetrack:record_detail', pk=record.pk)
        return JsonResponse({
            'kind': 'record-detail',
            'occurredOn': record.occurred_on.isoformat(),
            'content': record.content,
            'labels': [{'id': label.pk, 'name': label.name} for label in record.labels.all()],
        })


class RecordModalDeleteView(LoginRequiredMixin, View):
    login_url = '/login/'

    def post(self, request, pk):
        record = get_object_or_404(RecordService.get_queryset(request.user), pk=pk)
        RecordService.delete(record)
        return JsonResponse({'deleted': True, 'id': record.pk})



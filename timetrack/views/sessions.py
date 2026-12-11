from django.contrib import messages
from django.contrib.auth.mixins import LoginRequiredMixin
from django.core.exceptions import ValidationError
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views import View

from boards.models import Card
from boards.services import CardService
from timetrack.formatting import format_duration, legacy_session_times, notes_for_display
from timetrack.forms import TimeEntryForm
from timetrack.models import ConceptLabel, LabelTreeRelation, Metric, MetricMeasurement, TimeEntry
from timetrack.services import TimeEntryService
from timetrack.services import ClassificationService



def is_spa_request(request):
    return request.headers.get('X-Requested-With') == 'XMLHttpRequest'


def form_errors(form):
    return {
        field: [error['message'] for error in errors]
        for field, errors in form.errors.get_json_data().items()
    }


def form_value(form, name):
    if name not in form.fields:
        return None
    value = form[name].value()
    if value is None:
        return None
    if hasattr(value, 'isoformat'):
        return value.isoformat()
    if name in {'labels', 'concepts'}:
        if hasattr(value, 'values_list'):
            value = value.values_list('pk', flat=True)
        return [item.pk if hasattr(item, 'pk') else str(item) for item in value]
    return str(value)


def session_form_payload(form, form_action, *, title, submit_label, can_start_timer=False, delete_url=None, source=None):
    values = {
        'description': form_value(form, 'description') or '',
        'notes': form_value(form, 'notes') or '',
        'occurred_on': form_value(form, 'occurred_on') or '',
        'labels': form_value(form, 'labels') or [],
        'concepts': form_value(form, 'concepts') or [],
        'card': form_value(form, 'card') or '',
    }
    if 'duration_minutes' in form.fields:
        values['duration_minutes'] = form_value(form, 'duration_minutes') or ''
    linked_card = form.fields['card'].queryset.filter(pk=values['card']).first() if values['card'] else None
    return {
        'kind': 'session-form',
        'title': title,
        'submitLabel': submit_label,
        'formAction': form_action,
        'quickLabelUrl': reverse('timetrack:label_quick_create'),
        'labelSearchUrl': reverse('timetrack:label_search'),
        'canStartTimer': can_start_timer,
        'deleteUrl': delete_url,
        'sourceDescription': source.description if source else None,
        'linkedCard': {'id': linked_card.pk, 'title': linked_card.title} if linked_card else None,
        'includeDuration': 'duration_minutes' in form.fields,
        'values': values,
        'labels': [
            {'id': label.pk, 'name': label.name}
            for label in form.fields['labels'].queryset.filter(pk__in=values['labels'])
        ],
        'concepts': [{'id': concept.pk, 'name': concept.name} for concept in form.fields['concepts'].queryset],
        'metrics': metric_form_context(form),
        **classification_context(form.user),
    }


def metric_form_context(form):
    entry = form.instance if form.instance and form.instance.pk else None
    metrics = Metric.objects.filter(owner=form.user).prefetch_related('labels', 'concepts')
    latest = {}
    if entry:
        for measurement in MetricMeasurement.objects.filter(time_entry=entry).order_by('metric_id', '-measured_on', '-created_at', '-id'):
            latest.setdefault(measurement.metric_id, measurement.value)
    return [{
        'id': metric.pk, 'name': metric.name, 'unit': metric.unit,
        'label_ids': [label.pk for label in metric.labels.all()],
        'concept_ids': [concept.pk for concept in metric.concepts.all()],
        'value': str(latest[metric.pk]) if metric.pk in latest else '',
        'previouslyMeasured': metric.pk in latest,
    } for metric in metrics]


def session_detail_payload(entry):
    status_labels = {
        TimeEntry.Status.RUNNING: 'Em andamento',
        TimeEntry.Status.PAUSED: 'Pausada',
        TimeEntry.Status.COMPLETED: 'Concluída',
    }
    visible_card = (
        CardService.get_queryset(entry.user).filter(pk=entry.card_id).first()
        if entry.card_id else None
    )
    return {
        'kind': 'session-detail',
        'title': entry.description,
        'description': entry.description,
        'notes': notes_for_display(entry.notes),
        **legacy_session_times(entry.notes),
        'occurredOn': entry.occurred_on.isoformat(),
        'duration': format_duration(entry.current_duration_seconds()),
        'status': status_labels[entry.status],
        'card': {
            'title': visible_card.title,
            'url': reverse('card_detail', args=[visible_card.pk]),
        } if visible_card else None,
        'labels': [{'id': label.pk, 'name': label.name} for label in ClassificationService.effective_labels(entry)],
        'concepts': [{'id': concept.pk, 'name': concept.name} for concept in ClassificationService.effective_concepts(entry)],
        'measurements': [{
            'id': measurement.pk, 'metric': measurement.metric.name, 'unit': measurement.metric.unit,
            'value': str(measurement.value), 'measuredOn': measurement.measured_on.isoformat(),
        } for measurement in entry.metric_measurements.select_related('metric')],
    }


def classification_context(user):
    return {
        'label_tree_edges': list(LabelTreeRelation.objects.filter(
            tree__owner=user,
        ).values(
            'tree_id', 'source_label_id', 'related_label_id',
            'source_label__name', 'related_label__name',
        )),
        'label_concepts': list(ConceptLabel.objects.filter(
            concept__owner=user,
        ).values('label_id', 'concept_id', 'concept__name')),
    }


class SessionModalDetailView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request, pk):
        entry = get_object_or_404(
            TimeEntryService.get_queryset(request.user).prefetch_related('labels'), pk=pk,
        )
        if is_spa_request(request):
            return JsonResponse(session_detail_payload(entry))
        return render(request, 'timetrack/sessions/modal_detail.html', {
            'entry': entry,
            'notes_display': notes_for_display(entry.notes),
            'legacy_times': legacy_session_times(entry.notes),
            'duration_label': format_duration(entry.current_duration_seconds()),
            'effective_labels': ClassificationService.effective_labels(entry),
            'effective_concepts': ClassificationService.effective_concepts(entry),
        })


class SessionDuplicateView(LoginRequiredMixin, View):
    login_url = '/login/'
    template_name = 'timetrack/components/modal_form.html'

    def get_source(self, request, pk):
        return get_object_or_404(TimeEntryService.get_queryset(request.user), pk=pk)

    def get_initial(self, source):
        return {
            'description': source.description,
            'notes': source.notes,
            'occurred_on': timezone.localdate(),
            'labels': list(source.labels.values_list('pk', flat=True)),
            'concepts': list(source.concepts.values_list('pk', flat=True)),
        }

    def get(self, request, pk):
        source = self.get_source(request, pk)
        form = TimeEntryForm(user=request.user, initial=self.get_initial(source))
        form_action = reverse('timetrack:session_duplicate', args=[source.pk])
        if is_spa_request(request):
            return JsonResponse(session_form_payload(
                form, form_action, title='Duplicar sessão', submit_label='Criar sessão', source=source,
            ))
        return render(request, self.template_name, {
            'form': form,
            'source': source,
            'form_action': reverse('timetrack:session_duplicate', args=[source.pk]),
            'card_title': 'Dados da sessão',
            'submit_label': 'Criar sessão',
            'show_quick_label_button': True,
            **classification_context(request.user),
        })

    def post(self, request, pk):
        source = self.get_source(request, pk)
        form = TimeEntryForm(request.POST, user=request.user)
        if form.is_valid():
            try:
                entry = TimeEntryService.create(form, user=request.user)
            except ValidationError as error:
                form.add_error(None, error)
                if is_spa_request(request):
                    return JsonResponse({'saved': False, 'errors': form_errors(form)}, status=400)
                return render(request, self.template_name, {
                    'form': form, 'source': source, 'form_action': reverse('timetrack:session_duplicate', args=[source.pk]),
                    'card_title': 'Dados da sessão', 'submit_label': 'Criar sessão', 'show_quick_label_button': True,
                    **classification_context(request.user),
                })
            return JsonResponse({'saved': True, 'id': entry.pk}, status=201)
        if is_spa_request(request):
            return JsonResponse({'saved': False, 'errors': form_errors(form)}, status=400)
        return render(request, self.template_name, {
            'form': form,
            'source': source,
            'form_action': reverse('timetrack:session_duplicate', args=[source.pk]),
            'card_title': 'Dados da sessão',
            'submit_label': 'Criar sessão',
            'show_quick_label_button': True,
            **classification_context(request.user),
        })


class SessionQuickCreateView(LoginRequiredMixin, View):
    login_url = '/login/'
    template_name = 'timetrack/components/modal_form.html'

    def get(self, request):
        card = None
        card_id = request.GET.get('card_id')
        if card_id:
            card = get_object_or_404(CardService.get_queryset(request.user), pk=card_id)
        initial = {'occurred_on': timezone.localdate()}
        if card:
            initial.update(
                description=card.title,
                labels=list(card.labels.values_list('pk', flat=True)),
                card=card.pk,
            )
        form = TimeEntryForm(
            user=request.user,
            initial=initial,
            timer_mode=True,
        )
        form_action = reverse('timetrack:session_quick_create')
        if is_spa_request(request):
            return JsonResponse(session_form_payload(
                form, form_action, title='Nova sessão', submit_label='Criar sessão', can_start_timer=True,
            ))
        return render(request, self.template_name, {
            'form': form,
            'form_action': reverse('timetrack:session_quick_create'),
            'submit_label': 'Criar sessão',
            'card_title': 'Dados da sessão',
            'enable_timer_start': True,
            'show_quick_label_button': True,
            **classification_context(request.user),
        })

    def post(self, request):
        timer_mode = request.POST.get('action') == 'start_timer'
        form = TimeEntryForm(request.POST, user=request.user, timer_mode=timer_mode)
        if form.is_valid() and not timer_mode and form.cleaned_data.get('duration_minutes') is None:
            form.add_error('duration_minutes', 'Informe a duração da sessão.')
        if form.is_valid():
            try:
                entry = TimeEntryService.create(form, user=request.user)
            except ValidationError as error:
                form.add_error(None, ' '.join(error.messages))
            else:
                result = {
                    'saved': True,
                    'id': entry.pk,
                    'status': entry.status,
                    'timer_started_at': entry.timer_started_at.isoformat() if entry.timer_started_at else None,
                    'duration_seconds': entry.duration_seconds,
                }
                if entry.card_id:
                    result['returnUrl'] = reverse('card_detail', args=[entry.card_id])
                return JsonResponse(result, status=201)
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return JsonResponse({'saved': False, 'errors': form_errors(form)}, status=400)
        return render(request, self.template_name, {
            'form': form,
            'form_action': reverse('timetrack:session_quick_create'),
            'submit_label': 'Criar sessão',
            'card_title': 'Dados da sessão',
            'enable_timer_start': True,
            'show_quick_label_button': True,
            **classification_context(request.user),
        })


class SessionStartFromCardView(LoginRequiredMixin, View):
    login_url = '/login/'

    def post(self, request, card_id):
        card = get_object_or_404(CardService.get_queryset(request.user), pk=card_id)
        form = TimeEntryForm(user=request.user, timer_mode=True, data={
            'description': card.title,
            'notes': '',
            'occurred_on': timezone.localdate().isoformat(),
            'labels': list(card.labels.values_list('pk', flat=True)),
            'concepts': [],
            'card': card.pk,
        })
        if form.is_valid():
            try:
                TimeEntryService.create(form, user=request.user)
            except ValidationError as error:
                messages.error(request, ' '.join(error.messages))
            else:
                messages.success(request, 'Cronômetro iniciado para este cartão.')
                return redirect('card_detail', pk=card.pk)
        else:
            messages.error(request, 'Não foi possível iniciar o cronômetro: ' + ' '.join(
                error['message'] for errors in form.errors.get_json_data().values() for error in errors
            ))
        return redirect('card_detail', pk=card.pk)


class SessionEditModalView(LoginRequiredMixin, View):
    login_url = '/login/'
    template_name = 'timetrack/components/modal_form.html'

    def get_entry(self, request, pk):
        return get_object_or_404(TimeEntryService.get_queryset(request.user), pk=pk)

    def get_form(self, request, entry):
        return TimeEntryForm(
            request.POST if request.method == 'POST' else None,
            user=request.user,
            instance=entry,
            include_duration=entry.status != TimeEntry.Status.RUNNING,
        )

    def get_context(self, form, entry):
        return {
            'form': form,
            'form_action': reverse('timetrack:session_edit_modal', args=[entry.pk]),
            'submit_label': 'Salvar alterações',
            'card_title': 'Dados da sessão',
            'show_quick_label_button': True,
            'delete_url': reverse('timetrack:session_delete_modal', args=[entry.pk]),
            **classification_context(self.request.user),
        }

    def get(self, request, pk):
        entry = self.get_entry(request, pk)
        form = self.get_form(request, entry)
        if is_spa_request(request):
            return JsonResponse(session_form_payload(
                form,
                reverse('timetrack:session_edit_modal', args=[entry.pk]),
                title='Editar sessão',
                submit_label='Salvar alterações',
                delete_url=reverse('timetrack:session_delete_modal', args=[entry.pk]),
            ))
        return render(request, self.template_name, self.get_context(form, entry))

    def post(self, request, pk):
        entry = self.get_entry(request, pk)
        form = self.get_form(request, entry)
        if form.is_valid():
            try:
                TimeEntryService.update(form, entry, user=request.user)
            except ValidationError as error:
                form.add_error(None, error)
                if is_spa_request(request):
                    return JsonResponse({'saved': False, 'errors': form_errors(form)}, status=400)
                return render(request, self.template_name, self.get_context(form, entry))
            return JsonResponse({'saved': True, 'id': entry.pk})
        if is_spa_request(request):
            return JsonResponse({'saved': False, 'errors': form_errors(form)}, status=400)
        return render(request, self.template_name, self.get_context(form, entry))


class SessionDeleteModalView(LoginRequiredMixin, View):
    login_url = '/login/'

    def post(self, request, pk):
        entry = get_object_or_404(TimeEntryService.get_queryset(request.user), pk=pk)
        TimeEntryService.delete(entry)
        return JsonResponse({'deleted': True, 'id': pk})

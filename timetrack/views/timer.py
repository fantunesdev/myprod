from django.contrib import messages
from django.contrib.auth.mixins import LoginRequiredMixin
from django.http import Http404, JsonResponse
from django.shortcuts import get_object_or_404, redirect
from django.urls import reverse
from django.views import View

from boards.services import CardService
from timetrack.models import TimeEntry
from timetrack.services import ActiveTimerExists, InvalidTimerState, TimeEntryService


class TimerActionView(LoginRequiredMixin, View):
    login_url = '/login/'
    actions = {'pausar': 'pause', 'retomar': 'resume', 'finalizar': 'finish'}

    def post(self, request, pk, action):
        service_action = self.actions.get(action)
        if service_action is None:
            raise Http404
        entry = get_object_or_404(TimeEntryService.get_queryset(request.user), pk=pk)
        try:
            entry = TimeEntryService.change_timer_state(entry.pk, request.user, service_action)
        except ActiveTimerExists:
            if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
                return JsonResponse({'updated': False, 'error': 'Já existe outro cronômetro em andamento.'}, status=409)
            messages.error(request, 'Já existe outro cronômetro em andamento.')
        except InvalidTimerState:
            if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
                return JsonResponse({'updated': False, 'error': 'O cronômetro já foi atualizado.'}, status=409)
            messages.info(request, 'O cronômetro já foi atualizado.')
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            return JsonResponse({
                'updated': True,
                'id': entry.pk,
                'status': entry.status,
                'duration_seconds': entry.duration_seconds,
                'timer_started_at': entry.timer_started_at.isoformat() if entry.timer_started_at else None,
                'description': entry.description,
                'occurred_on': entry.occurred_on.isoformat(),
                'actions': {
                    'pause': reverse('timetrack:timer_action', args=[entry.pk, 'pausar']),
                    'resume': reverse('timetrack:timer_action', args=[entry.pk, 'retomar']),
                    'finish': reverse('timetrack:timer_action', args=[entry.pk, 'finalizar']),
                },
            })
        return_card_id = request.POST.get('return_to_card')
        if return_card_id == str(entry.card_id) and entry.card_id and CardService.get_queryset(request.user).filter(pk=entry.card_id).exists():
            return redirect('card_detail', pk=entry.card_id)
        return redirect('timetrack:week', year=entry.occurred_on.isocalendar().year,
                         week=entry.occurred_on.isocalendar().week)

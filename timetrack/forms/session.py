from decimal import Decimal, ROUND_HALF_UP

from django import forms
from django.core.exceptions import ValidationError
from django.db.models import Q

from boards.models import Card
from boards.services import CardService
from common.forms import BaseForm
from common.models import Label
from timetrack.models import Concept, TimeEntry
from timetrack.services.concept import ConceptService
from timetrack.services.label import LabelService


class TimeEntryForm(BaseForm):
    card = forms.ModelChoiceField(queryset=Card.objects.none(), required=False, widget=forms.HiddenInput())
    duration_minutes = forms.DecimalField(
        label='Duração (minutos)', required=False, min_value=Decimal('0.009'),
        max_digits=9, decimal_places=3,
        widget=forms.NumberInput(attrs={'step': '0.001', 'min': '0.009'}),
    )

    class Meta:
        model = TimeEntry
        fields = ['description', 'notes', 'occurred_on', 'labels', 'concepts', 'card']
        widgets = {
            'description': forms.Textarea(attrs={'rows': 2}),
            'notes': forms.Textarea(attrs={'rows': 4}),
            'occurred_on': forms.DateInput(format='%Y-%m-%d', attrs={'type': 'date'}),
            'labels': forms.CheckboxSelectMultiple(),
            'concepts': forms.CheckboxSelectMultiple(),
        }

    def __init__(self, *args, user, timer_mode=False, include_duration=True, **kwargs):
        self.user = user
        self.timer_mode = timer_mode
        super().__init__(*args, **kwargs)
        labels = LabelService.get_queryset(user)
        if self.instance and self.instance.pk:
            labels = Label.objects.filter(
                Q(pk__in=labels) | Q(pk__in=self.instance.labels.all())
            ).distinct()
        self.fields['labels'].queryset = labels
        cards = CardService.get_queryset(user)
        if self.instance and self.instance.pk and self.instance.card_id:
            cards = Card.objects.filter(Q(pk__in=cards.values('pk')) | Q(pk=self.instance.card_id))
        self.fields['card'].queryset = cards
        concepts = ConceptService.get_queryset(user)
        if self.instance and self.instance.pk:
            concepts = Concept.objects.filter(
                Q(pk__in=concepts.values('pk'))
                | Q(pk__in=self.instance.concepts.values('pk'))
            )
        self.fields['concepts'].queryset = concepts.distinct()
        self.fields['description'].label = 'Descrição'
        self.fields['notes'].label = 'Anotações'
        self.fields['occurred_on'].label = 'Data'
        self.fields['labels'].label = 'Etiquetas'
        self.fields['concepts'].label = 'Conceitos'
        self.fields['concepts'].help_text = 'Conceitos escolhidos diretamente. Etiquetas relacionadas também podem associar conceitos automaticamente.'
        self.fields['duration_minutes'].help_text = 'Usada no lançamento manual; o cronômetro ignora este valor.'
        if not include_duration:
            self.fields.pop('duration_minutes')
        elif self.instance and self.instance.pk and not self.is_bound:
            self.initial['duration_minutes'] = (Decimal(self.instance.duration_seconds) / Decimal(60)).quantize(
                Decimal('0.001'), rounding=ROUND_HALF_UP,
            )
        if 'duration_minutes' in self.fields:
            self.fields['duration_minutes'].required = not timer_mode

    def clean(self):
        cleaned = super().clean()
        number = forms.DecimalField(max_digits=18, decimal_places=6)
        self.metric_values = {}
        for key, raw_value in self.data.items():
            if not key.startswith('metric_') or not raw_value.strip():
                continue
            try:
                metric_id = int(key[7:])
                self.metric_values[metric_id] = number.clean(raw_value)
            except (ValueError, ValidationError):
                self.add_error(None, f'Informe um valor numérico válido para {key}.')
        return cleaned

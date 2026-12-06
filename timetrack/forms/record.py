from django import forms
from django.db.models import Q

from common.forms import BaseForm
from common.models import Label
from timetrack.models import Record
from timetrack.services.label import LabelService


class RecordForm(BaseForm):
    class Meta:
        model = Record
        fields = ['content', 'occurred_on', 'labels']
        widgets = {
            'content': forms.Textarea(attrs={'rows': 6}),
            'occurred_on': forms.DateInput(format='%Y-%m-%d', attrs={'type': 'date'}),
            'labels': forms.CheckboxSelectMultiple(),
        }

    def __init__(self, *args, user, **kwargs):
        self.user = user
        super().__init__(*args, **kwargs)
        self.fields['content'].label = 'Conteúdo'
        self.fields['occurred_on'].label = 'Data do acontecimento'
        self.fields['labels'].label = 'Etiquetas'
        labels = LabelService.get_queryset(user)
        if self.instance and self.instance.pk:
            labels = Label.objects.filter(Q(pk__in=labels) | Q(pk__in=self.instance.labels.all()))
        self.fields['labels'].queryset = labels.distinct()

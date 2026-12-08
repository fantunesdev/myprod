from django.urls import path

from timetrack.views import QuickLabelCreateView, LabelView

urlpatterns = [
    path('etiquetas/', LabelView.as_view(action='list'), name='label_list'),
    path('etiquetas/criar-rapido/', QuickLabelCreateView.as_view(), name='label_quick_create'),
]

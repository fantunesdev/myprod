from django.urls import path

from timetrack.views import LabelSearchView, QuickLabelCreateView, LabelView

urlpatterns = [
    path('etiquetas/buscar/', LabelSearchView.as_view(), name='label_search'),
    path('etiquetas/', LabelView.as_view(action='list'), name='label_list'),
    path('etiquetas/criar-rapido/', QuickLabelCreateView.as_view(), name='label_quick_create'),
]

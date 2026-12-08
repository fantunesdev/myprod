from django.urls import path

from timetrack.views import RecordModalCreateView, RecordModalDeleteView, RecordModalDetailView, RecordModalEditView, RecordView

urlpatterns = [
    path('registros/', RecordView.as_view(action='list'), name='record_list'),
    path('registros/criar-rapido/', RecordModalCreateView.as_view(), name='record_modal_create'),
    path('registros/<int:pk>/detalhe/modal/', RecordModalDetailView.as_view(), name='record_modal_detail'),
    path('registros/<int:pk>/editar/modal/', RecordModalEditView.as_view(), name='record_modal_edit'),
    path('registros/<int:pk>/excluir/modal/', RecordModalDeleteView.as_view(), name='record_modal_delete'),
    path('registros/novo/', RecordView.as_view(action='create'), name='record_create'),
    path('registros/<int:pk>/editar/', RecordView.as_view(action='update'), name='record_update'),
    path('registros/<int:pk>/', RecordView.as_view(action='detail'), name='record_detail'),
    path('registros/<int:pk>/excluir/', RecordView.as_view(action='delete'), name='record_delete'),
]

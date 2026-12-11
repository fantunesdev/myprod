from django.urls import path

from timetrack.views import (
    SessionDeleteModalView, SessionDuplicateView, SessionEditModalView, SessionModalDetailView,
    SessionQuickCreateView, SessionStartFromCardView, TimerActionView,
)

urlpatterns = [
    path('sessoes/rapida/', SessionQuickCreateView.as_view(), name='session_quick_create'),
    path('sessoes/cartao/<int:card_id>/iniciar/', SessionStartFromCardView.as_view(), name='session_start_from_card'),
    path('sessoes/<int:pk>/detalhe/modal/', SessionModalDetailView.as_view(), name='session_modal_detail'),
    path('sessoes/<int:pk>/editar/modal/', SessionEditModalView.as_view(), name='session_edit_modal'),
    path('sessoes/<int:pk>/excluir/modal/', SessionDeleteModalView.as_view(), name='session_delete_modal'),
    path('sessoes/<int:pk>/duplicar/', SessionDuplicateView.as_view(), name='session_duplicate'),
    path('sessoes/<int:pk>/cronometro/<str:action>/', TimerActionView.as_view(), name='timer_action'),
]

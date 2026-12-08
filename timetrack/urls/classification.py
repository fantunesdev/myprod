from django.urls import path

from timetrack.views import ConceptView, LabelTreeView
from timetrack.views.classification import ClassificationAPIView

urlpatterns = [
    path('spa/classificacao/', ClassificationAPIView.as_view(), name='classification_api'),
    path('conceitos/', ConceptView.as_view(action='list'), name='concept_list'),
    path('arvores/', LabelTreeView.as_view(action='list'), name='tree_list'),
    path('arvores/<int:pk>/', LabelTreeView.as_view(action='detail'), name='tree_detail'),
]

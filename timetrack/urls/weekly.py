from django.urls import path

from timetrack.views import LabelActivitiesAPIView, LabelActivitiesPageView, WeeklyOverviewView
from timetrack.views.analytics import AnalyticsAPIView, AnalyticsPageView, MeasurementAPIView

urlpatterns = [
    path('analises/etiquetas/atividades/', LabelActivitiesPageView.as_view(), name='label_activities_page'),
    path('spa/analises/etiquetas/atividades/', LabelActivitiesAPIView.as_view(), name='label_activities_api'),
    path('analises/', AnalyticsPageView.as_view(), name='analytics_page'),
    path('spa/analises/', AnalyticsAPIView.as_view(), name='analytics_api'),
    path('analises/medicoes/<int:pk>/', MeasurementAPIView.as_view(), name='measurement_api'),
    path('', WeeklyOverviewView.as_view(), name='week_current'),
    path('semana/<int:year>/<int:week>/', WeeklyOverviewView.as_view(), name='week'),
]

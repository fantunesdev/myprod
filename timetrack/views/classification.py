from collections import defaultdict

from django.contrib.auth.mixins import LoginRequiredMixin
from django.shortcuts import get_object_or_404
from django.http import JsonResponse
from django.views import View

from timetrack.forms import ConceptForm, LabelTreeForm, LabelTreeRelationForm
from timetrack.forms.classification import MetricForm
from timetrack.forms import LabelForm
from common.models import Label
from timetrack.models import Concept, LabelTree, LabelTreeRelation, Metric
from timetrack.services import ConceptService, LabelService, LabelTreeService
from timetrack.views.base import TimeTrackModelFormView
from django.urls import reverse
from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.db.models.deletion import ProtectedError


def build_tree_branches(relations):
    children = defaultdict(set)
    names = {}
    node_ids, specific_ids = set(), set()
    for relation in relations:
        broad_id, specific_id = relation.related_label_id, relation.source_label_id
        names[broad_id] = relation.related_label.name
        names[specific_id] = relation.source_label.name
        children[broad_id].add(specific_id)
        node_ids.update((broad_id, specific_id))
        specific_ids.add(specific_id)

    def build_node(label_id, ancestors):
        descendants = []
        for child_id in sorted(children[label_id], key=lambda item: (names[item].casefold(), item)):
            if child_id not in ancestors:
                descendants.append(build_node(child_id, ancestors | {child_id}))
        return {'id': label_id, 'name': names[label_id], 'children': descendants}

    roots = sorted(node_ids - specific_ids, key=lambda item: (names[item].casefold(), item))
    if not roots:
        roots = sorted(node_ids, key=lambda item: (names[item].casefold(), item))
    return [build_node(root_id, {root_id}) for root_id in roots]


def classification_page(request, section, tree_id=None):
    labels = list(LabelService.get_queryset(request.user))
    navigation_urls = {
        'labels': reverse('timetrack:label_list'),
        'labelActivities': reverse('timetrack:label_activities_page'),
        'concepts': reverse('timetrack:concept_list'),
        'metrics': reverse('timetrack:classification_api') + '?section=metrics',
        'trees': reverse('timetrack:tree_list'),
    }
    if section == 'labels':
        items = [{'id': x.pk, 'name': x.name, 'editable': x.owner_id == request.user.pk} for x in labels]
        return {'kind': 'classification', 'section': section, 'title': 'Etiquetas', 'items': items,
                'description': 'Etiquetas reutilizáveis para agrupar sessões.', 'navigationUrls': navigation_urls}
    if section == 'concepts':
        items = [{'id': x.pk, 'name': x.name, 'description': x.description,
                  'labels': [{'id': l.pk, 'name': l.name} for l in x.labels.all()]}
                 for x in ConceptService.get_queryset(request.user).prefetch_related('labels')]
        return {'kind': 'classification', 'section': section, 'title': 'Conceitos', 'items': items,
                'labels': [{'id': l.pk, 'name': l.name} for l in labels],
                'description': 'Áreas amplas que você acompanha.', 'navigationUrls': navigation_urls}
    if section == 'metrics':
        items = [{'id': x.pk, 'name': x.name, 'unit': x.unit, 'description': x.description,
                  'concepts': [{'id': c.pk, 'name': c.name} for c in x.concepts.all()],
                  'labels': [{'id': l.pk, 'name': l.name} for l in x.labels.all()]}
                 for x in Metric.objects.filter(owner=request.user).prefetch_related('concepts', 'labels')]
        return {'kind': 'classification', 'section': section, 'title': 'Métricas', 'items': items,
                'labels': [{'id': l.pk, 'name': l.name} for l in labels],
                'concepts': [{'id': c.pk, 'name': c.name} for c in ConceptService.get_queryset(request.user)],
                'description': 'Medidas quantitativas reutilizáveis.', 'navigationUrls': navigation_urls}
    trees = LabelTreeService.get_queryset(request.user).prefetch_related('relations__source_label', 'relations__related_label')
    if tree_id:
        tree = get_object_or_404(trees, pk=tree_id)
        rels = list(tree.relations.select_related('source_label', 'related_label'))
        return {'kind': 'classification', 'section': 'tree-detail', 'title': tree.name, 'description': tree.description,
                'tree': {'id': tree.pk, 'name': tree.name, 'description': tree.description},
                'branches': build_tree_branches(rels),
                'relations': [{'id': r.pk, 'source': {'id': r.source_label_id, 'name': r.source_label.name}, 'related': {'id': r.related_label_id, 'name': r.related_label.name}} for r in rels],
                'labels': [{'id': l.pk, 'name': l.name} for l in labels],
                'backUrl': reverse('timetrack:tree_list'), 'navigationUrls': navigation_urls}
    items = [{'id': x.pk, 'name': x.name, 'description': x.description, 'relationCount': x.relations.count(),
              'detailUrl': reverse('timetrack:tree_detail', args=[x.pk])} for x in trees]
    return {'kind': 'classification', 'section': 'trees', 'title': 'Árvores de etiquetas',
            'description': 'Relações reutilizáveis entre etiquetas.', 'items': items,
            'navigationUrls': navigation_urls}


class ClassificationAPIView(LoginRequiredMixin, View):
    login_url = '/login/'

    def get(self, request):
        section = request.GET.get('section', 'labels')
        tree_id = request.GET.get('tree')
        data = classification_page(request, section, tree_id)
        data['backUrl'] = reverse('timetrack:week_current')
        data['apiUrl'] = reverse('timetrack:classification_api')
        return JsonResponse(data)

    def post(self, request):
        section, action = request.POST.get('section'), request.POST.get('action')
        pk = request.POST.get('id')
        model_form = {'labels': (Label, LabelForm), 'concepts': (Concept, ConceptForm), 'metrics': (Metric, MetricForm), 'trees': (LabelTree, LabelTreeForm)}
        if section == 'tree-detail' and action in {'relation-add', 'relation-delete'}:
            tree = get_object_or_404(LabelTreeService.get_queryset(request.user), pk=pk)
            if action == 'relation-delete':
                relation = get_object_or_404(LabelTreeRelation, pk=request.POST.get('relation_id'), tree=tree)
                relation.delete()
                return JsonResponse({'saved': True})
            form = LabelTreeRelationForm(request.POST, user=request.user, tree=tree)
            if form.is_valid():
                relation = form.save(commit=False); relation.tree = tree; relation.save()
                return JsonResponse({'saved': True}, status=201)
            return JsonResponse({'errors': form.errors.get_json_data()}, status=400)
        if section not in model_form:
            return JsonResponse({'error': 'Ação inválida.'}, status=400)
        model, form_class = model_form[section]
        instance = None
        if pk:
            queryset = {'labels': LabelService.get_queryset(request.user),
                        'concepts': ConceptService.get_queryset(request.user), 'metrics': Metric.objects.filter(owner=request.user), 'trees': LabelTreeService.get_queryset(request.user)}[section]
            instance = get_object_or_404(queryset, pk=pk)
        if action == 'delete':
            if instance is None:
                return JsonResponse({'error': 'Item não encontrado.'}, status=404)
            if section == 'labels' and instance.owner_id != request.user.pk:
                return JsonResponse({'error': 'Você não pode excluir esta etiqueta.'}, status=403)
            try:
                if section == 'metrics':
                    instance.delete()
                else:
                    {'labels': LabelService, 'concepts': ConceptService, 'trees': LabelTreeService}[section].delete(instance)
            except (ProtectedError, ValidationError, IntegrityError) as error:
                return JsonResponse({'error': str(error) or 'Este item não pode ser excluído.'}, status=400)
            return JsonResponse({'saved': True})
        if action not in {'create', 'update'} or (action == 'update' and instance is None):
            return JsonResponse({'error': 'Ação inválida.'}, status=400)
        form = form_class(request.POST, user=request.user, instance=instance)
        if form.is_valid():
            obj = form.save(commit=False)
            if section == 'labels': obj.owner = request.user
            if section in {'concepts', 'metrics', 'trees'}: obj.owner = request.user
            obj.save(); form.save_m2m()
            return JsonResponse({'saved': True}, status=201 if instance is None else 200)
        return JsonResponse({'errors': form.errors.get_json_data()}, status=400)


class ConceptView(TimeTrackModelFormView):
    model, service = Concept, ConceptService
    template_names = {'list': 'timetrack/concepts/list.html'}

    def render_action(self, request, action, context):
        if action == 'list':
            context['page_data'] = classification_page(request, 'concepts')
            context['page_data'].update(apiUrl=reverse('timetrack:classification_api'), backUrl=reverse('timetrack:week_current'), weekUrl=reverse('timetrack:week_current'), openInModal=True)
        context.update(vite_dev_server=settings.VITE_DEV_SERVER, vite_dev_server_url=settings.VITE_DEV_SERVER_URL)
        return super().render_action(request, action, context)

class LabelTreeView(TimeTrackModelFormView):
    model, service = LabelTree, LabelTreeService
    template_names = {'list': 'timetrack/trees/list.html', 'detail': 'timetrack/trees/detail.html'}
    object_context_name = 'tree'

    def render_action(self, request, action, context):
        if action == 'list':
            context['page_data'] = classification_page(request, 'trees')
            context['page_data'].update(apiUrl=reverse('timetrack:classification_api'), backUrl=reverse('timetrack:week_current'), weekUrl=reverse('timetrack:week_current'), openInModal=True)
        context.update(vite_dev_server=settings.VITE_DEV_SERVER, vite_dev_server_url=settings.VITE_DEV_SERVER_URL)
        if action == 'detail':
            tree = context['object']
            context['page_data'] = classification_page(request, 'tree-detail', tree.pk)
            context['page_data'].update(apiUrl=reverse('timetrack:classification_api'), backUrl=reverse('timetrack:tree_list'), weekUrl=reverse('timetrack:week_current'), openInModal=True)
        return super().render_action(request, action, context)

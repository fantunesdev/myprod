import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SessionDetailContent } from '../sessions/SessionDialogContent.jsx';

const localDate = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const formatDuration = seconds => {
    const minutes = Math.floor(Math.max(0, seconds) / 60);
    const hours = Math.floor(minutes / 60);
    return hours ? `${hours}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`;
};
const prettyDate = value => new Date(`${value}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' });
const formatTimelineLabel = (period, scale) => {
    if (scale === 'year') {
        const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
        return months[Number(period.slice(5, 7)) - 1] || period.slice(5);
    }
    if (scale === 'week') {
        const day = new Date(`${period}T00:00:00Z`);
        const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
        return `${String(day.getUTCDate()).padStart(2, '0')}\n(${weekdays[day.getUTCDay()]})`;
    }
    return period.slice(-2);
};

function contextChart(type, id, nodeId = '') {
    if (type === 'concept') return { level: 'nodes', contextType: type, contextId: String(id), treeId: '', nodeId: '' };
    if (type === 'tree') return { level: 'nodes', contextType: type, contextId: String(id), treeId: String(id), nodeId: nodeId ? String(nodeId) : '' };
    return null;
}

function DrilldownBarChart({ items, title, onSelect, onBack, interactive = true }) {
    const canvasRef = useRef(null);
    const chartRef = useRef(null);
    const callbacksRef = useRef(null);
    callbacksRef.current = { onSelect, onBack, interactive };
    const itemsRef = useRef(items);
    itemsRef.current = items;

    useEffect(() => {
        const Chart = window.Chart;
        if (!Chart || !canvasRef.current) return undefined;
        chartRef.current = new Chart(canvasRef.current.getContext('2d'), {
            type: 'bar',
            data: { labels: [], datasets: [{ label: 'Tempo', data: [], backgroundColor: 'rgba(139, 0, 0, 0.78)', borderColor: 'rgba(139, 0, 0, 1)', borderWidth: 1 }] },
            plugins: [{
                afterDatasetsDraw(chart) {
                    const items = itemsRef.current;
                    if (!items.some(item => item.groupName)) return;
                    const bars = chart.getDatasetMeta(0).data;
                    const area = chart.chartArea;
                    const ctx = chart.ctx;
                    let start = 0;
                    while (start < items.length) {
                        let end = start;
                        while (end + 1 < items.length && items[end + 1].groupName === items[start].groupName) end += 1;
                        const first = bars[start]?._model;
                        const last = bars[end]?._model;
                        if (first && last) {
                            const left = first.x - first.width / 2 - 8;
                            const right = last.x + last.width / 2 + 8;
                            const top = area.top - 5;
                            const bottom = area.bottom + 5;
                            const radius = 7;
                            ctx.save();
                            ctx.strokeStyle = 'rgba(190, 190, 190, 0.38)';
                            ctx.lineWidth = 1;
                            ctx.beginPath();
                            ctx.moveTo(left + radius, top);
                            ctx.lineTo(right - radius, top);
                            ctx.quadraticCurveTo(right, top, right, top + radius);
                            ctx.lineTo(right, bottom - radius);
                            ctx.quadraticCurveTo(right, bottom, right - radius, bottom);
                            ctx.lineTo(left + radius, bottom);
                            ctx.quadraticCurveTo(left, bottom, left, bottom - radius);
                            ctx.lineTo(left, top + radius);
                            ctx.quadraticCurveTo(left, top, left + radius, top);
                            ctx.closePath();
                            ctx.stroke();
                            ctx.fillStyle = '#cccccc';
                            ctx.font = '12px sans-serif';
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'bottom';
                            ctx.fillText(items[start].groupName, (left + right) / 2, top - 3);
                            ctx.restore();
                        }
                        start = end + 1;
                    }
                },
            }],
            options: {
                responsive: true, maintainAspectRatio: false, legend: { display: false },
                layout: { padding: { top: 18 } },
                scales: {
                    xAxes: [{ ticks: { fontColor: '#cccccc' }, gridLines: { color: '#303030' } }],
                    yAxes: [{ ticks: { beginAtZero: true, fontColor: '#999999', callback: value => formatDuration(value) },
                        gridLines: { color: '#303030' }, scaleLabel: { display: true, labelString: 'Tempo investido', fontColor: '#cccccc' } }],
                },
                title: { display: true, text: title, fontColor: '#cccccc' },
                tooltips: { callbacks: { label: item => formatDuration(item.yLabel) } },
                onClick: (event, elements) => {
                    if (!callbacksRef.current.interactive) return;
                    if (elements?.length) callbacksRef.current.onSelect(itemsRef.current[elements[0]._index]);
                    else callbacksRef.current.onBack?.();
                },
                onHover: (event, elements) => { chartRef.current.canvas.style.cursor = callbacksRef.current.interactive && elements?.length ? 'pointer' : 'default'; },
            },
        });
        return () => { chartRef.current?.destroy(); chartRef.current = null; };
    }, []);

    useEffect(() => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.data.labels = items.map(item => item.name);
        chart.data.datasets[0].data = items.map(item => item.seconds);
        chart.options.title.text = title;
        chart.update();
    }, [items, title]);

    return <div className="tt-analysis-bar-chart">
        <canvas ref={canvasRef} role="img" aria-label={`${title}.${interactive ? ' Clique em uma barra para detalhar; clique fora das barras para voltar.' : ''}`} />
        {!items.length && <p className="tt-muted">Sem dados neste nível. Use “Voltar” para retornar.</p>}
    </div>;
}

function MetricTrend({ metric, onSelect }) {
    if (!metric.points.length) return null;
    const values = metric.points.map(point => Number(point.value));
    const min = Math.min(...values); const max = Math.max(...values);
    const x = index => metric.points.length === 1 ? 300 : 18 + index * (564 / (metric.points.length - 1));
    const y = value => 72 - ((value - min) / (max - min || 1)) * 56;
    const line = metric.points.map((point, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(Number(point.value))}`).join(' ');
    const maxTime = Math.max(1, ...metric.points.map(point => point.timeInvestedSeconds));
    return <div className="tt-analysis-trend">
        <svg viewBox="0 0 600 90" role="img" aria-label={`Evolução de ${metric.name}, unidade ${metric.unit}`}>
            <path d={line} fill="none" stroke="#8b0000" strokeWidth="3" />
            {metric.points.map((point, index) => <circle key={point.period} cx={x(index)} cy={y(Number(point.value))} r="5" fill="#8b0000" role="button" tabIndex="0" aria-label={`${point.period}: ${point.value} ${metric.unit}; ${formatDuration(point.timeInvestedSeconds)} investidos no contexto`} onClick={() => onSelect(point)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') onSelect(point); }} />)}
        </svg>
        <div className="tt-analysis-investment-bars" aria-label="Tempo investido nos períodos das medições">
            {metric.points.map(point => <button key={point.period} onClick={() => onSelect(point)} title={`${point.period}: ${formatDuration(point.timeInvestedSeconds)} investidos`}><i style={{ height: `${Math.max(3, point.timeInvestedSeconds / maxTime * 100)}%` }} /><span>{point.period.slice(-2)}</span></button>)}
        </div>
        <small className="tt-muted">Evolução ({metric.unit}) · tempo investido no contexto nos períodos das medições</small>
    </div>;
}

export default function Analytics({ initialPage }) {
    const [scale, setScale] = useState(initialPage.scale || 'week');
    const [date, setDate] = useState(initialPage.date || localDate());
    const [context, setContext] = useState({ type: initialPage.contextType || '', id: initialPage.contextId || '', nodeId: initialPage.nodeId || '' });
    const [chartGroup, setChartGroup] = useState(initialPage.contextType === 'label' ? 'labels' : 'concepts');
    const [chartNav, setChartNav] = useState(() => contextChart(initialPage.contextType, initialPage.contextId, initialPage.nodeId));
    const [chartTrail, setChartTrail] = useState([]);
    const [chartSessionIds, setChartSessionIds] = useState([]);
    const [metricIds, setMetricIds] = useState(initialPage.metricIds || []);
    const [page, setPage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [detail, setDetail] = useState(null);
    const [measurementEdit, setMeasurementEdit] = useState(null);
    const [saving, setSaving] = useState(false);
    const csrf = document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;

    const query = useMemo(() => {
        const params = new URLSearchParams({ scale, date });
        if (context.type && context.id) {
            params.set('context', context.type);
            params.set('context_id', context.id);
        }
        if (context.nodeId) params.set('node_id', context.nodeId);
        if (metricIds.length) params.set('metrics', metricIds.join(','));
        return params.toString();
    }, [scale, date, context, metricIds]);

    const load = useCallback(async () => {
        setLoading(true); setError('');
        try {
            const response = await fetch(`${initialPage.apiUrl}?${query}`, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Não foi possível carregar as análises.');
            setPage(result);
        } catch (e) { setError(e.message); }
        finally { setLoading(false); }
    }, [initialPage.apiUrl, query]);

    useEffect(() => { load(); }, [load]);

    const selectContext = event => {
        const [type, id] = event.target.value.split(':');
        const next = type && id ? { type, id, nodeId: '' } : { type: '', id: '', nodeId: '' };
        setContext(next);
        setChartGroup(type === 'label' ? 'labels' : 'concepts');
        setChartNav(contextChart(next.type, next.id));
        setChartTrail([]);
        setChartSessionIds([]);
    };
    const clearChartContext = () => {
        setContext({ type: '', id: '', nodeId: '' });
        setChartNav(null); setChartTrail([]); setChartSessionIds([]);
    };
    const backChart = () => {
        if (chartTrail.length) {
            const previous = chartTrail[chartTrail.length - 1];
            setChartTrail(items => items.slice(0, -1));
            if (previous === null) clearChartContext();
            else {
                setChartNav(previous.nav);
                setChartSessionIds(previous.sessionIds || []);
            }
        } else if (chartNav) clearChartContext();
        else setChartSessionIds([]);
    };
    const chooseChartGroup = group => {
        setChartGroup(group);
        clearChartContext();
    };
    const changeScale = value => {
        setScale(value);
        const now = new Date(`${date}T12:00:00`);
        if (value === 'week') now.setDate(now.getDate() - now.getDay() + 1);
        if (value === 'month') now.setDate(1);
        if (value === 'year') { now.setMonth(0, 1); }
        setDate(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
    };
    const shiftPeriod = direction => {
        const next = new Date(`${date}T12:00:00`);
        if (scale === 'week') next.setDate(next.getDate() + direction * 7);
        if (scale === 'month') next.setMonth(next.getMonth() + direction, 1);
        if (scale === 'year') next.setFullYear(next.getFullYear() + direction, 0, 1);
        setDate(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`);
    };
    const openSession = async id => {
        const response = await fetch(page.urls.sessionDetail.replace('{id}', id), { headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
        if (response.ok) setDetail({ type: 'session', data: await response.json() });
    };
    const openRecord = async id => {
        const response = await fetch(page.urls.recordDetail.replace('{id}', id), { headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json' } });
        if (response.ok) setDetail({ type: 'record', data: await response.json() });
    };
    const saveMeasurement = async event => {
        event.preventDefault(); setSaving(true);
        const form = new FormData(event.currentTarget); form.set('action', 'update');
        const response = await fetch(`${page.urls.measurement}${measurementEdit.id}/`, { method: 'POST', body: form, headers: { 'X-CSRFToken': csrf || '', 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'same-origin' });
        const result = await response.json(); setSaving(false);
        if (!response.ok) { setError(result.errors?.join(' ') || result.error || 'Não foi possível corrigir a medição.'); return; }
        setMeasurementEdit(null); load();
    };
    const deleteMeasurement = async id => {
        if (!window.confirm('Excluir esta medição?')) return;
        const form = new FormData(); form.set('action', 'delete');
        const response = await fetch(`${page.urls.measurement}${id}/`, { method: 'POST', body: form, headers: { 'X-CSRFToken': csrf || '', 'X-Requested-With': 'XMLHttpRequest' }, credentials: 'same-origin' });
        if (!response.ok) { setError('Não foi possível excluir a medição.'); return; }
        load();
    };
    const sessionById = useMemo(() => new Map((page?.sessions || []).map(item => [item.id, item])), [page]);
    const metricItems = (page?.metrics || []).filter(item => !metricIds.length || metricIds.includes(String(item.id)));
    const selectedTree = chartNav?.level === 'nodes'
        ? page?.trees?.find(tree => String(tree.id) === chartNav.treeId)
        : null;
    const selectedNode = selectedTree?.nodes.find(node => String(node.id) === chartNav.nodeId);
    const chartContextReady = !chartNav || (page?.context.type === chartNav.contextType
        && String(page?.context.id) === chartNav.contextId);
    const chartItems = !chartContextReady ? [] : !chartNav
        ? chartGroup === 'concepts' ? page?.concepts || [] : (page?.labels || []).map(item => {
            const groupName = item.concepts?.length ? item.concepts.join(' / ') : 'Sem conceito';
            return { ...item, groupName };
        }).sort((a, b) => a.groupName.localeCompare(b.groupName, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'))
        : chartNav.level === 'nodes' && !chartNav.treeId
            ? (() => {
                const trees = (page?.trees || []).filter(tree => tree.seconds > 0);
                const startingNodes = trees.flatMap(tree => tree.nodes.filter(node =>
                    node.name.localeCompare(page?.context.name || '', 'pt-BR', { sensitivity: 'base' }) === 0
                    && !tree.nodes.some(parent => parent.children.includes(node.id))
                ).map(node => ({ tree, node })));
                const directChildren = startingNodes.flatMap(({ tree, node }) => node.children
                    .map(id => tree.nodes.find(child => child.id === id))
                    .filter(child => child && child.seconds > 0)
                    .map(child => ({ ...child, id: `${tree.id}:${child.id}`, nodeId: String(child.id), treeId: String(tree.id) })));
                if (directChildren.length) return directChildren;
                return trees.flatMap(tree => tree.nodes.filter(node =>
                    !tree.nodes.some(parent => parent.children.includes(node.id)) && node.seconds > 0
                ).map(node => ({ ...node, id: `${tree.id}:${node.id}`, nodeId: String(node.id), treeId: String(tree.id) })));
            })()
            : selectedTree
                ? (chartNav.nodeId
                    ? (selectedNode?.children || []).map(id => selectedTree.nodes.find(node => node.id === id)).filter(Boolean)
                    : selectedTree.nodes.filter(node => !selectedTree.nodes.some(parent => parent.children.includes(node.id))))
                : [];
    const chartTitle = `Tempo por ${chartGroup === 'concepts' ? 'conceito' : 'etiqueta'}`;
    const chartContextName = chartNav?.treeId
        ? `${page?.context.name || ''}${selectedNode?.name && selectedNode.name !== page?.context.name ? ` › ${selectedNode.name}` : ''}`
        : page?.context.name || '';
    const drillChart = item => {
        if (!chartNav) {
            const type = chartGroup === 'concepts' ? 'concept' : 'label';
            setContext({ type, id: String(item.id), nodeId: '' });
            setChartTrail([null]);
            setChartNav({ level: 'nodes', contextType: type, contextId: String(item.id), treeId: '', nodeId: '' });
            setChartSessionIds(item.entryIds || []);
        } else if (chartNav.level === 'nodes' && !chartNav.treeId) {
            setChartTrail(items => [...items, { nav: chartNav, sessionIds: chartSessionIds }]);
            setChartNav({ level: 'nodes', contextType: chartNav.contextType, contextId: chartNav.contextId,
                treeId: String(item.treeId), nodeId: String(item.nodeId) });
            setChartSessionIds(item.entryIds || []);
        } else {
            setChartTrail(items => [...items, { nav: chartNav, sessionIds: chartSessionIds }]);
            setChartNav({ ...chartNav, nodeId: String(item.id) });
            setChartSessionIds(item.entryIds || []);
        }
    };

    return <main className="tt-page tt-analysis-page">
        <nav className="tt-analysis-nav"><a className="btn" href={initialPage.weekUrl}>Visão semanal</a><span>Análises</span><a className="btn" href={initialPage.labelActivitiesUrl}>Atividades por etiqueta</a></nav>
        <div className="tt-heading"><div><p className="tt-eyebrow">TIMETRACK</p><h1>Análises</h1><p>Explore tempo, evolução e registros por período ou contexto.</p></div></div>
        <section className="tt-analysis-controls">
            <label>Escala<select className="form-control" value={scale} onChange={e => changeScale(e.target.value)}><option value="week">Semanal</option><option value="month">Mensal</option><option value="year">Anual</option></select></label>
            <label>Data de referência<input className="form-control" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
            <label className="tt-analysis-context">Contexto<select className="form-control" value={context.type && context.id ? `${context.type}:${context.id}` : ''} onChange={selectContext}>
                <option value="">Visão geral</option>
        <optgroup label="Conceitos">{page?.contextOptions?.concepts.map(item => <option key={item.id} value={`concept:${item.id}`}>{item.name}</option>)}</optgroup>
                <optgroup label="Etiquetas">{page?.contextOptions?.labels.map(item => <option key={item.id} value={`label:${item.id}`}>{item.name}</option>)}</optgroup>
        <optgroup label="Árvores">{page?.contextOptions?.trees.map(item => <option key={item.id} value={`tree:${item.id}`}>{item.name}</option>)}</optgroup>
            </select></label>
            <div className="tt-analysis-period"><button className="btn" onClick={() => shiftPeriod(-1)} aria-label="Período anterior">‹</button><strong>{page ? `${prettyDate(page.start)} – ${prettyDate(page.end)}` : 'Carregando período'}</strong><button className="btn" onClick={() => shiftPeriod(1)} aria-label="Próximo período">›</button></div>
        </section>
        {error && <div className="tt-errors" role="alert">{error}</div>}{loading && <p className="tt-muted">Atualizando análises…</p>}
        {page && <>
            <p className="tt-muted">As sessões são atribuídas pelo dia de ocorrência. Cronômetros em andamento entram com a duração corrente; sessões pausadas usam o tempo já acumulado.</p>
            <section className="tt-analysis-kpis">
                <article><small>Tempo investido</small><strong>{formatDuration(page.summary.totalSeconds)}</strong><span>Total único de sessões</span></article>
                <article><small>Sessões</small><strong>{page.summary.sessionCount}</strong><span>Frequência no período</span></article>
                <article><small>Dias com atividade</small><strong>{page.summary.activeDays}</strong><span>Consistência</span></article>
                <article><small>Registros</small><strong>{page.summary.recordCount}</strong><span>Sem contabilizar duração</span></article>
            </section>
            <div className="tt-analysis-grid">
                <section className="tt-panel"><h2>Tempo e frequência</h2><div className="tt-analysis-timeline">{page.timeline.map(point => <button key={point.period} title={`${point.sessionCount} sessões · ${formatDuration(point.seconds)}`} onClick={() => setDetail({ type: 'bucket', ids: point.entryIds, title: point.period })}>
                    <i style={{ height: `${Math.max(3, point.seconds / Math.max(1, ...page.timeline.map(x => x.seconds)) * 100)}%` }} /><span>{formatTimelineLabel(point.period, scale)}</span>
                </button>)}</div><p className="tt-muted">Clique em um ponto para abrir as sessões do intervalo.</p></section>
                <section className="tt-panel tt-analysis-context-chart">
                    <div className="tt-analysis-chart-heading"><h2>{chartTitle}</h2><div className="tt-inline-actions">
                        <button className={`btn${chartGroup === 'concepts' ? ' btn-primary' : ''}`} onClick={() => chooseChartGroup('concepts')}>Conceitos</button>
                        <button className={`btn${chartGroup === 'labels' ? ' btn-primary' : ''}`} onClick={() => chooseChartGroup('labels')}>Etiquetas</button>
                        {chartNav && <button className="btn" onClick={backChart}>‹ Voltar</button>}
                    </div></div>
                    {chartNav && chartContextName && <p className="tt-analysis-breadcrumb">Visão geral › {chartContextName}</p>}
                    <DrilldownBarChart items={chartItems} title={chartTitle} onSelect={drillChart} onBack={backChart} interactive={chartGroup === 'concepts'} />
                </section>
            </div>
            <section className="tt-panel"><div className="tt-analysis-title-row"><h2>Métricas</h2><label>Selecionar medidas<select className="form-control" multiple value={metricIds} onChange={e => setMetricIds([...e.target.selectedOptions].map(o => o.value))}>{page.metricOptions.map(item => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}</select></label></div>
                {metricItems.length ? <div className="tt-analysis-metrics">{metricItems.map(metric => <article key={metric.id}><h3>{metric.name} <small>({metric.unit})</small></h3>{metric.points.length ? <><MetricTrend metric={metric} onSelect={point => setDetail({ type: 'measurements', ids: point.measurementIds })} />{metric.points.map(point => <button key={point.period} className="tt-analysis-point" onClick={() => setDetail({ type: 'measurements', ids: point.measurementIds })}><span>{point.period}</span><b>{point.value} {metric.unit}</b><small>{point.measurementIds.length} medições · {formatDuration(point.timeInvestedSeconds)} no contexto · {formatDuration(point.measurementSessionSeconds)} nas sessões medidas</small></button>)}</> : <p className="tt-muted">Sem medições no período.</p>}</article>)}</div> : <p className="tt-muted">Selecione uma ou mais métricas para comparar evolução e tempo investido.</p>}
                {metricItems.length > 1 && <p className="tt-muted">Comparação lado a lado; as unidades permanecem independentes. O valor de cada ponto é o último registro no intervalo; abra o ponto para consultar o histórico completo.</p>}
            </section>
            {(() => {
                const selectedIds = new Set(chartSessionIds);
                const totalSessions = chartSessionIds.length
                    ? page.sessions.filter(item => selectedIds.has(item.id))
                    : page.sessions;
                return <section className="tt-panel"><h2>Sessões que compõem o total ({totalSessions.length})</h2>{totalSessions.length ? <div className="tt-analysis-record-list">{totalSessions.map(item => <button key={item.id} onClick={() => openSession(item.id)}><time>{prettyDate(item.occurredOn)}</time><strong>{item.description}</strong><span>{formatDuration(item.durationSeconds)}</span></button>)}</div> : <p className="tt-muted">Nenhuma sessão neste contexto e período.</p>}</section>;
            })()}
            <section className="tt-panel"><h2>Registros relacionados ({page.records.length})</h2>{page.records.length ? <div className="tt-analysis-record-list">{page.records.map(item => <button key={item.id} onClick={() => openRecord(item.id)}><time>{prettyDate(item.occurredOn)}</time><strong>{item.content}</strong><span>{item.labels.map(label => label.name).join(', ')}</span></button>)}</div> : <p className="tt-muted">Nenhum registro relacionado por etiquetas.</p>}</section>
            <section className="tt-panel"><h2>Medições de origem ({page.measurements.length})</h2>{page.measurements.length ? <div className="tt-analysis-record-list">{page.measurements.map(item => <div key={item.id}><time>{prettyDate(item.measuredOn)}</time><strong>{item.metric}: {item.value} {item.unit}</strong><span>{item.entryDescription}</span><button className="btn" onClick={() => setMeasurementEdit(item)}>Corrigir</button><button className="btn tt-danger-link" onClick={() => deleteMeasurement(item.id)}>Excluir</button></div>)}</div> : <p className="tt-muted">Nenhuma medição para o período.</p>}</section>
        </>}
        {detail && <dialog open className={`tt-dialog tt-analysis-dialog${detail.type === 'session' ? ' tt-session-detail-dialog' : ''}`}><div className="tt-dialog-heading"><h2>{detail.data?.title || detail.title || (detail.type === 'session' ? 'Detalhe da sessão' : detail.type === 'record' ? 'Registro' : 'Registros de origem')}</h2><button className="tt-dialog-close" onClick={() => setDetail(null)}>×</button></div>
            {detail.type === 'session' && <SessionDetailContent data={detail.data} />}
            {detail.type === 'record' && <div className="box-body"><p>{prettyDate(detail.data.occurredOn)}</p><p>{detail.data.content}</p><p>{detail.data.labels.map(item => item.name).join(', ')}</p></div>}
            {detail.type === 'bucket' && <div className="tt-analysis-record-list">{detail.ids.map(id => { const s = sessionById.get(id); return s && <button key={id} onClick={() => openSession(id)}><time>{prettyDate(s.occurredOn)}</time><strong>{s.description}</strong><span>{formatDuration(s.durationSeconds)}</span></button>; })}</div>}
            {detail.type === 'measurements' && <div className="tt-analysis-record-list">{detail.ids.map(id => { const m = page.measurements.find(item => item.id === id); return m && <div key={id}><time>{prettyDate(m.measuredOn)}</time><strong>{m.metric}: {m.value} {m.unit}</strong><button className="btn" onClick={() => openSession(m.entryId)}>Abrir sessão</button><button className="btn" onClick={() => setMeasurementEdit(m)}>Corrigir</button></div>; })}</div>}
        </dialog>}
        {measurementEdit && <dialog open className="tt-dialog tt-analysis-dialog"><form className="tt-form" onSubmit={saveMeasurement}><div className="tt-dialog-heading"><h2>Corrigir medição</h2><button type="button" className="tt-dialog-close" onClick={() => setMeasurementEdit(null)}>×</button></div><p>{measurementEdit.metric} ({measurementEdit.unit}) · {measurementEdit.entryDescription}</p><label>Valor<input className="form-control" name="value" type="number" step="any" required defaultValue={measurementEdit.value} /></label><label>Data da medição<input className="form-control" name="measured_on" type="date" required defaultValue={measurementEdit.measuredOn} /></label><p className="tt-muted">A data da sessão não altera esta medição automaticamente.</p><div className="tt-form-actions"><button className="btn btn-primary" disabled={saving}>Salvar correção</button></div></form></dialog>}
    </main>;
}


import { useState } from 'react';
import ConfirmDeleteDialog from '../shared/ConfirmDeleteDialog.jsx';

function FieldErrors({ errors, name }) {
    return errors?.[name]?.length ? <div className="tt-errors">{errors[name].join(' ')}</div> : null;
}

export function RecordDetailContent({ data }) {
    return (
        <div className="box-body">
            <dl className="tt-session-details">
                <div><dt>Data do acontecimento</dt><dd>{new Date(`${data.occurredOn}T00:00:00Z`).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}</dd></div>
                <div className="tt-session-detail-wide"><dt>Conteúdo</dt><dd className="tt-record-cell">{data.content}</dd></div>
                <div className="tt-session-detail-wide"><dt>Etiquetas</dt><dd>{data.labels.length ? data.labels.map(label => <span className="tt-label" key={label.id}>{label.name}</span>) : '—'}</dd></div>
            </dl>
        </div>
    );
}

export default function RecordFormContent({ data, onSubmit, onDelete }) {
    const [values, setValues] = useState(data.values);
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [deleteConfirmationOpen, setDeleteConfirmationOpen] = useState(false);
    const csrfToken = document.querySelector('#timetrack-csrf-form [name="csrfmiddlewaretoken"]')?.value;

    const toggleLabel = rawId => {
        const id = String(rawId);
        const selected = new Set(values.labels.map(String));
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        setValues(current => ({ ...current, labels: [...selected] }));
    };

    const submit = async event => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setErrors({});
        const result = await onSubmit(data.formAction, new FormData(event.currentTarget));
        if (!result.ok) setErrors(result.errors || { __all__: [result.error || 'Não foi possível salvar o registro.'] });
        setSaving(false);
    };

    const remove = async () => {
        setSaving(true);
        const body = new FormData();
        if (csrfToken) body.set('csrfmiddlewaretoken', csrfToken);
        const result = await onDelete(data.deleteUrl, body);
        if (!result.ok) setErrors({ __all__: [result.error || 'Não foi possível excluir o registro.'] });
        else setDeleteConfirmationOpen(false);
        setSaving(false);
    };

    return (
        <>
        <section className="box box-primary tt-modal-card">
            <div className="box-body">
                <form className="tt-form tt-modal-form" onSubmit={submit}>
                    {errors.__all__?.length > 0 && <div className="tt-errors">{errors.__all__.join(' ')}</div>}
                    <div className="tt-field tt-field-content">
                        <label htmlFor="record-content">Conteúdo</label>
                        <textarea id="record-content" className="form-control" name="content" rows="6" required autoFocus value={values.content} onChange={event => setValues(current => ({ ...current, content: event.target.value }))} />
                        <FieldErrors errors={errors} name="content" />
                    </div>
                    <div className="tt-field tt-field-occurred_on">
                        <label htmlFor="record-date">Data do acontecimento</label>
                        <input id="record-date" className="form-control" type="date" name="occurred_on" required value={values.occurred_on} onChange={event => setValues(current => ({ ...current, occurred_on: event.target.value }))} />
                        <FieldErrors errors={errors} name="occurred_on" />
                    </div>
                    <div className="tt-field tt-field-labels tt-label-field">
                        <label>Etiquetas</label>
                        <ul id="id_labels">
                            {data.labels.map(label => {
                                const id = String(label.id);
                                const selected = values.labels.map(String).includes(id);
                                return (
                                    <li key={id}>
                                        <label className={selected ? 'tt-label-choice-selected' : ''}>
                                            <input type="checkbox" name="labels" value={id} checked={selected} onChange={() => toggleLabel(id)} />
                                            {label.name}
                                        </label>
                                    </li>
                                );
                            })}
                        </ul>
                        <FieldErrors errors={errors} name="labels" />
                    </div>
                    <div className="tt-form-actions">
                        <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar registro'}</button>
                        {data.deleteUrl && <button className="tt-icon-action tt-danger-link" type="button" onClick={() => setDeleteConfirmationOpen(true)} disabled={saving} title="Excluir registro" aria-label="Excluir registro"><i className="fa-solid fa-trash" aria-hidden="true" /></button>}
                    </div>
                </form>
            </div>
        </section>
        <ConfirmDeleteDialog open={deleteConfirmationOpen} title="Excluir registro" description="Esta ação não pode ser desfeita." busy={saving} onCancel={() => setDeleteConfirmationOpen(false)} onConfirm={remove} />
        </>
    );
}

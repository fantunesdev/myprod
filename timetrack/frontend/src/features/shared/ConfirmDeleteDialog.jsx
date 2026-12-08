import { useEffect, useRef, useState } from 'react';

export default function ConfirmDeleteDialog({ open, title, description, busy = false, onCancel, onConfirm }) {
    const ref = useRef(null);
    const [confirmed, setConfirmed] = useState(false);

    useEffect(() => {
        setConfirmed(false);
        if (open && ref.current && !ref.current.open) ref.current.showModal();
        if (!open && ref.current?.open) ref.current.close();
    }, [open]);

    return (
        <dialog
            className="tt-dialog tt-confirm-delete-dialog"
            ref={ref}
            aria-labelledby="tt-confirm-delete-title"
            onCancel={event => { event.preventDefault(); onCancel(); }}
            onClick={event => { if (event.target === event.currentTarget) onCancel(); }}
        >
            <form className="tt-dialog-form" onSubmit={event => { event.preventDefault(); if (confirmed && !busy) onConfirm(); }}>
                <div className="tt-dialog-heading">
                    <h2 id="tt-confirm-delete-title">{title}</h2>
                    <button className="tt-dialog-close" type="button" onClick={onCancel} aria-label="Fechar">×</button>
                </div>
                <p>{description}</p>
                <label className="tt-delete-confirm-choice">
                    <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
                    Confirmo que quero excluir.
                </label>
                <div className="tt-form-actions">
                    <button className="btn btn-danger" type="submit" disabled={!confirmed || busy}>{busy ? 'Excluindo…' : 'Excluir'}</button>
                    <button className="btn" type="button" onClick={onCancel} disabled={busy}>Cancelar</button>
                </div>
            </form>
        </dialog>
    );
}

(() => {
    const dialog = document.getElementById('card-modal');
    if (!dialog) return;
    const content = dialog.querySelector('.card-modal-content');
    let boardNeedsReload = false;

    const refreshBoardCards = async () => {
        const response = await fetch(window.location.href, {headers: {'X-Requested-With': 'XMLHttpRequest'}});
        if (!response.ok) throw new Error('Não foi possível atualizar os cartões.');
        const html = await response.text();
        const documentFromResponse = new DOMParser().parseFromString(html, 'text/html');
        const updatedColumns = documentFromResponse.querySelector('#board-columns');
        const columns = document.querySelector('#board-columns');
        if (!updatedColumns || !columns) throw new Error('Não foi possível atualizar os cartões.');
        columns.innerHTML = updatedColumns.innerHTML;
        if (window.applyBoardLabelContrast) window.applyBoardLabelContrast(columns);
    };

    dialog.addEventListener('close', async () => {
        if (!boardNeedsReload) return;
        boardNeedsReload = false;
        try {
            await refreshBoardCards();
        } catch (_) {
            window.location.reload();
        }
    });

    const loadCard = async url => {
        const response = await fetch(url, {headers: {'X-Requested-With': 'XMLHttpRequest'}});
        if (!response.ok) {
            const responseBody = await response.text();
            console.error('Card detail request failed', {
                url,
                status: response.status,
                response: responseBody,
            });
            throw new Error(`Não foi possível abrir o cartão (HTTP ${response.status}).`);
        }
        const html = await response.text();
        const documentFromResponse = new DOMParser().parseFromString(html, 'text/html');
        const card = documentFromResponse.querySelector('.card-detail');
        if (!card) throw new Error('A resposta não contém os detalhes do cartão.');
        content.replaceChildren(card);
        if (window.applyBoardLabelContrast) window.applyBoardLabelContrast(card);
        if (!dialog.open) dialog.showModal();
        dialog.scrollTop = 0;
    };

    document.addEventListener('click', event => {
        const openDelete = event.target.closest('[data-card-delete-open]');
        if (openDelete) {
            openDelete.closest('.card-detail').querySelector('[data-card-delete-dialog]').showModal();
            return;
        }
        const cancelDelete = event.target.closest('[data-card-delete-cancel]');
        if (cancelDelete) {
            cancelDelete.closest('[data-card-delete-dialog]').close();
            return;
        }
        const link = event.target.closest('a.card-modal-open');
        if (!link) return;
        event.preventDefault();
        loadCard(link.href).catch(error => {
            content.textContent = error.message;
            if (!dialog.open) dialog.showModal();
        });
    });

    document.addEventListener('click', event => {
        const card = event.target.closest('.board-card[data-detail-url]');
        if (!card || event.target.closest('a, button, form, input, textarea, select')) return;
        loadCard(card.dataset.detailUrl).catch(error => {
            content.textContent = error.message;
            if (!dialog.open) dialog.showModal();
        });
    });

    document.addEventListener('keydown', event => {
        const card = event.target.closest('.board-card[data-detail-url]');
        if (!card || event.target !== card || !['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        loadCard(card.dataset.detailUrl).catch(error => {
            content.textContent = error.message;
            if (!dialog.open) dialog.showModal();
        });
    });

    document.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
    });

    document.addEventListener('submit', async event => {
        const form = event.target.closest('#card-modal form');
        if (!form || event.defaultPrevented) return;
        event.preventDefault();
        const submitButtons = [...form.querySelectorAll('button[type="submit"], input[type="submit"]')];
        submitButtons.forEach(button => { button.disabled = true; });
        try {
            const response = await fetch(form.action || window.location.href, {
                method: (form.method || 'POST').toUpperCase(),
                body: new FormData(form),
                headers: {'X-Requested-With': 'XMLHttpRequest'},
            });
            if (!response.ok) throw new Error('Não foi possível salvar a alteração.');
            const html = await response.text();
            const documentFromResponse = new DOMParser().parseFromString(html, 'text/html');
            const card = documentFromResponse.querySelector('.card-detail');
            if (!card) {
                boardNeedsReload = true;
                dialog.close();
                return;
            }
            boardNeedsReload = true;
            if (!dialog.open) {
                boardNeedsReload = false;
                await refreshBoardCards().catch(() => window.location.reload());
                return;
            }
            content.replaceChildren(card);
            if (window.applyBoardLabelContrast) window.applyBoardLabelContrast(card);
        } catch (error) {
            window.alert(error.message);
            submitButtons.forEach(button => { button.disabled = false; });
        }
    });

    if (dialog.dataset.autoOpenUrl) {
        loadCard(dialog.dataset.autoOpenUrl).catch(error => {
            content.textContent = error.message;
            dialog.showModal();
        });
    }
})();

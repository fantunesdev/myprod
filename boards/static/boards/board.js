(() => {
    const columns = document.getElementById('board-columns');
    if (!columns) return;
    let draggedCard = null;
    let originStack = null;
    let originNextSibling = null;
    let acceptedDrop = false;

    const syncListSummaries = () => {
        columns.querySelectorAll('.board-column').forEach(column => {
            const stack = column.querySelector('.card-stack');
            const cards = stack.querySelectorAll('.board-card');
            const count = column.querySelector(':scope > h2 span');
            const emptyMessage = stack.querySelector('.empty-list');
            if (count) count.textContent = cards.length;
            if (cards.length && emptyMessage) emptyMessage.remove();
            if (!cards.length && !emptyMessage) {
                const message = document.createElement('p');
                message.className = 'empty-list';
                message.textContent = 'Arraste um cartão para cá.';
                stack.append(message);
            }
        });
    };

    columns.addEventListener('dragstart', event => {
        const card = event.target.closest('.board-card');
        if (!card) return;
        draggedCard = card;
        originStack = card.parentElement;
        originNextSibling = card.nextElementSibling;
        acceptedDrop = false;
        card.classList.add('is-dragging');
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', card.dataset.cardId);
    });

    columns.addEventListener('dragend', () => {
        if (draggedCard) {
            draggedCard.classList.remove('is-dragging');
            if (!acceptedDrop && originStack) {
                originStack.insertBefore(draggedCard, originNextSibling?.parentElement === originStack ? originNextSibling : null);
            }
        }
        syncListSummaries();
        draggedCard = null;
        originStack = null;
        originNextSibling = null;
        columns.querySelectorAll('.card-stack').forEach(stack => stack.classList.remove('is-drop-target'));
    });

    columns.addEventListener('dragover', event => {
        const stack = event.target.closest('.card-stack');
        if (!stack || !draggedCard) return;
        event.preventDefault();
        acceptedDrop = true;
        stack.querySelector('.empty-list')?.remove();
        stack.classList.add('is-drop-target');
        const after = [...stack.querySelectorAll('.board-card:not(.is-dragging)')]
            .find(card => event.clientY <= card.getBoundingClientRect().top + card.offsetHeight / 2);
        stack.insertBefore(draggedCard, after || null);
    });

    columns.addEventListener('dragleave', event => {
        const stack = event.target.closest('.card-stack');
        if (stack && !stack.contains(event.relatedTarget)) stack.classList.remove('is-drop-target');
    });

    columns.addEventListener('drop', async event => {
        const stack = event.target.closest('.card-stack');
        if (!stack || !draggedCard) return;
        event.preventDefault();
        stack.classList.remove('is-drop-target');
        const cards = [...stack.querySelectorAll('.board-card')];
        const form = draggedCard.querySelector('.move-card-token');
        const csrf = form.querySelector('[name=csrfmiddlewaretoken]').value;
        const payload = new URLSearchParams({list_id: stack.dataset.listId, position: cards.indexOf(draggedCard)});
        try {
            const response = await fetch(`/quadros/cartoes/${draggedCard.dataset.cardId}/mover/`, {
                method: 'POST',
                headers: {'X-CSRFToken': csrf, 'Content-Type': 'application/x-www-form-urlencoded'},
                body: payload,
            });
            if (!response.ok) window.location.reload();
            else syncListSummaries();
        } catch (_) {
            window.location.reload();
        }
    });
})();

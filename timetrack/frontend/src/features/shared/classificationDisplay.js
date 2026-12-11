export function conceptsWithoutDuplicateLabels(labels = [], concepts = []) {
    const normalize = name => name.trim().normalize('NFC').toLocaleLowerCase('pt-BR');
    const labelNames = new Set(labels.map(label => normalize(label.name)));
    return concepts.filter(concept => !labelNames.has(normalize(concept.name)));
}

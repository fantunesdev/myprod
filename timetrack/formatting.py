import re
from html.parser import HTMLParser


def format_duration(seconds):
    hours, remainder = divmod(seconds, 3600)
    minutes, _ = divmod(remainder, 60)
    return f'{hours}h {minutes:02}m' if hours else f'{minutes}m'


class _LegacyNotesParser(HTMLParser):
    BLOCK_TAGS = {'p', 'div', 'blockquote', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.code_start = None

    def handle_starttag(self, tag, attrs):
        if tag == 'br':
            self.parts.append('\n')
        elif tag == 'li':
            self.parts.append('\n- ')
        elif tag in self.BLOCK_TAGS:
            self.parts.append('\n\n')
        elif tag == 'code':
            self.code_start = len(self.parts)

    def handle_endtag(self, tag):
        if tag == 'code' and self.code_start is not None:
            content = ''.join(self.parts[self.code_start:]).strip()
            self.parts[self.code_start:] = []
            if '\n' in content:
                self.parts.append(f'\n```\n{content}\n```\n')
            else:
                self.parts.append(f'`{content}`')
            self.code_start = None
        elif tag == 'li':
            self.parts.append('\n')
        elif tag in self.BLOCK_TAGS:
            self.parts.append('\n\n')

    def handle_data(self, data):
        self.parts.append(data)


_HTML_NOTES_TAG = re.compile(
    r'</?(?:p|br|div|blockquote|pre|h[1-6]|ul|ol|li|code|strong|b|em|i|a)\b[^>]*>',
    re.IGNORECASE,
)


def notes_for_display(value):
    """Convert legacy rich-text notes to readable, safe plain/Markdown text."""
    if not value:
        return ''
    text = _legacy_note_text(value)
    text = re.sub(r'(?m)^Horário original: início .*; fim .*$', '', text)
    text = re.sub(r'(?m)^\[Atividades #[0-9]+\]\s*$', '', text)
    text = re.sub(r'\n[ \t]*\n(?:[ \t]*\n)+', '\n\n', text)
    return text.strip()


def legacy_session_times(value):
    """Extract original Atividades timestamps from the migration note, if present."""
    if not value:
        return {}
    text = _legacy_note_text(value)
    match = re.search(r'(?m)^Horário original: início\s+([^;]+);\s*fim\s+(.+?)\s*$', text)
    if not match:
        return {}
    return {
        'originalStart': match.group(1).strip().rstrip('.'),
        'originalEnd': match.group(2).strip().rstrip('.'),
    }


def _legacy_note_text(value):
    if _HTML_NOTES_TAG.search(value):
        parser = _LegacyNotesParser()
        parser.feed(value)
        parser.close()
        value = ''.join(parser.parts)
    return value.replace('\xa0', ' ').replace('\r\n', '\n').replace('\r', '\n')

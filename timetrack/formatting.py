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

    def handle_starttag(self, tag, attrs):
        if tag == 'br':
            self.parts.append('\n')
        elif tag == 'li':
            self.parts.append('\n- ')
        elif tag in self.BLOCK_TAGS:
            self.parts.append('\n\n')

    def handle_endtag(self, tag):
        if tag == 'li':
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
    if _HTML_NOTES_TAG.search(value):
        parser = _LegacyNotesParser()
        parser.feed(value)
        parser.close()
        value = ''.join(parser.parts)
    text = value.replace('\xa0', ' ').replace('\r\n', '\n').replace('\r', '\n')
    text = re.sub(r'(?m)^Horário original: início .*; fim .*$', '', text)
    text = re.sub(r'(?m)^\[Atividades #[0-9]+\]\s*$', '', text)
    text = re.sub(r'\n[ \t]*\n(?:[ \t]*\n)+', '\n\n', text)
    return text.strip()

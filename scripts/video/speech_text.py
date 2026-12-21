"""How a narration line is turned into something a voice can say, and how long it rests between sentences.

No heavy imports, so the unit tests can run anywhere. `narrate.py` does the speaking.

The captions show the line as written; the voice gets `spoken()`: symbols and units written out as words,
no brackets, colons or semicolons for the voice to read out or stumble over. The line is then cut into
sentences, each said on its own, with a rest after each that depends on how the sentence ended.
"""
import re

# How long the voice rests after a sentence, in seconds. A person pauses a little after a statement,
# a little longer after a question and longer again between paragraphs; never so long the screen sits idle.
REST_AFTER = {'.': 0.32, '!': 0.30, '?': 0.40}
REST_AFTER_PARAGRAPH = 0.55

_UNITS = [
    # (what is written after a number, what is said). Longest first, so "N/mm²" wins over "N".
    (r'N/mm²|N/mm2', 'newtons per square millimetre'),
    (r'N·m|N\.m|N m|Nm', 'newton metres'),
    (r'kg/m³|kg/m3', 'kilograms per cubic metre'),
    (r'g/cm³|g/cm3', 'grams per cubic centimetre'),
    (r'mm²|mm2', 'square millimetres'),
    (r'mm³|mm3', 'cubic millimetres'),
    (r'rpm', 'revolutions per minute'),
    (r'mm', 'millimetres'),
    (r'cm', 'centimetres'),
    (r'kg', 'kilograms'),
    (r'lbs?', 'pounds'),
    (r'kHz', 'kilohertz'),
    (r'Hz', 'hertz'),
    (r'kN', 'kilonewtons'),
    (r'mA', 'milliamps'),
    (r'Ah', 'amp hours'),
    (r'Wh', 'watt hours'),
    (r'kW', 'kilowatts'),
    (r'W', 'watts'),
    (r'V', 'volts'),
    (r'A', 'amps'),
    (r'N', 'newtons'),
    (r'MPa', 'megapascals'),
    (r'GPa', 'gigapascals'),
    (r'g', 'grams'),
    (r'm', 'metres'),
    (r's', 'seconds'),
    (r'°C', 'degrees Celsius'),
    (r'°', 'degrees'),
    (r'%', 'percent'),
]
# A number, then (optionally a space and) a unit that ends the word. "5 N" and "5N" are both newtons, "5 Not" is not.
_UNIT_AFTER_NUMBER = re.compile(
    r'(?P<number>\d(?:[\d,]*\d)?(?:\.\d+)?)\s?(?P<unit>' + '|'.join(unit for unit, _ in _UNITS) + r')(?![A-Za-z0-9])')

def _unit_said(written: str) -> str:
    for pattern, said in _UNITS:
        if re.fullmatch(pattern, written):
            return said
    return written


def _number_and_unit(match: 're.Match[str]') -> str:
    number = match.group('number').replace(',', '')
    unit = match.group('unit')
    # "1 mm" is one millimetre, not one millimetres.
    said = _unit_said(unit)
    if number in ('1', '1.0') and said.endswith('s') and not said.endswith('Celsius') and unit not in ('Hz', 'lb', 'lbs'):
        said = said[:-1]
    return f'{number} {said}'


_WORDS = [
    (r'\be\.g\.', 'for example'),
    (r'\bi\.e\.', 'that is'),
    (r'\bvs\.?', 'versus'),
    (r'\betc\.', 'and so on'),
    (r'\bDC\b', 'D C'),
    (r'\bAC\b', 'A C'),
    (r'\bPETG\b', 'pet-gee'),
    (r'\bTPU\b', 'T P U'),
    (r'\bSRT\b', 'S R T'),
    (r'\bCAD\b', 'cad'),
    (r'\bSF\b', 'safety factor'),
]


def spoken(text: str) -> str:
    """The line as it should be said: symbols and units as words, nothing the voice would read out as punctuation."""
    said = text.replace('\u2014', ', ').replace('\u2013', ' to ')
    said = re.sub(r'[`*_#]', '', said)
    for pattern, replacement in _WORDS:
        said = re.sub(pattern, replacement, said)
    said = said.replace('+/-', ' plus or minus ').replace('\u00b1', ' plus or minus ')
    said = re.sub(r'(?<=\d)\s?[x\u00d7]\s?(?=\d)', ' by ', said)
    said = re.sub(r'(?<=\d)\s?:\s?(?=\d)', ' to ', said)
    said = re.sub(r'\s?(?:->|\u2192)\s?', ' to ', said)
    said = said.replace('~', 'about ').replace('&', ' and ')
    said = re.sub(r'(?<=\d)\s?/\s?(?=\d)', ' over ', said)
    # "N/mm²" and "N·m" before the general rule, so the unit is not cut in half.
    said = _UNIT_AFTER_NUMBER.sub(_number_and_unit, said)
    said = re.sub(r'\bN/mm²|\bN/mm2', 'newtons per square millimetre', said)
    # Brackets become the commas a person would pause at; a colon or semicolon becomes a comma.
    said = re.sub(r'\s*[(\[]\s*', ', ', said)
    said = re.sub(r'\s*[)\]]\s*(?=[.!?,]|$)', '', said)
    said = re.sub(r'\s*[)\]]\s*', ', ', said)
    said = re.sub(r'\s*[;:](?!\d)\s*', ', ', said)
    said = re.sub(r'\s*,(\s*,)+', ',', said)
    said = re.sub(r',\s*([.!?])', r'\1', said)
    said = re.sub(r'\s+', ' ', said)
    return said.strip()


def sentences(text: str) -> list[dict]:
    """The line cut into the sentences a person would say, each with the rest that follows it.

    Each is `{'text': as written, 'said': for the voice, 'rest': seconds}`. A blank line in the text is a new
    paragraph, and rests longer. The last sentence has no rest: the assembly decides what follows a line.
    """
    found: list[dict] = []
    for paragraph in re.split(r'\n\s*\n', text.strip()):
        flat = re.sub(r'\s+', ' ', paragraph).strip()
        if not flat:
            continue
        for sentence in re.split(r'(?<=[.!?])\s+(?=[A-Z0-9"\u201c\u2018])', flat):
            sentence = sentence.strip()
            if not sentence:
                continue
            found.append({'text': sentence, 'said': spoken(sentence), 'rest': REST_AFTER.get(sentence[-1], REST_AFTER['.'])})
        if found:
            found[-1]['rest'] = REST_AFTER_PARAGRAPH
    if found:
        found[-1]['rest'] = 0.0
    return found

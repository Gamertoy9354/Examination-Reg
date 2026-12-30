"""Run after npm run test:browser. Requires PyMuPDF."""
from pathlib import Path
import fitz


root = Path(__file__).resolve().parents[1] / 'output' / 'pdf'
sports = [
    ('Cricket', 11, 4), ('Volleyball', 6, 6), ('Kabaddi', 7, 5),
    ('Tug of War', 10, 0), ('Kho-Kho', 9, 3),
]
names = [
    'Dev Patel', 'Arjun Desai', 'Krish Shah', 'Kunal Patel', 'Vihaan Rana',
    'Devansh Mehta', 'Yash Parmar', 'Aryan Mishra', 'Om Joshi', 'Neel Sharma',
    'Raj Shah', 'Varun Desai', 'Rahul Patel', 'Mihir Shah', 'Naman Joshi',
]


def check(page, index):
    sport, starters, reserves = sports[index]
    text = page.get_text()
    assert abs(page.rect.width - 595.32) < .1 and abs(page.rect.height - 841.92) < .1
    assert 'RNGPIT Sports Carnival 2027' in text and '06/01/2026' not in text
    assert sport + ' Tournament' in text and 'L-ODSC-001,R0' in text
    assert ('Cricheroes Name' in text) == (index == 0)
    assert all(x in text for x in ['Signature of Captain', 'Signature of C.R.', 'Head of the Department'])
    if index:
        assert ('Industrial Chemistry' if index % 2 else 'Wealth Management') in text
    else:
        assert 'Multiple departments' in text
    # Check each value within its original printed cell, including the empty slots.
    bounds = [57, 131, 311, 422, 509, 567] if index == 0 else [59, 176, 401, 509, 567]
    for i in range(15):
        y = (265 if index == 0 else 262.35) + 27.45 * i + (0.6 if i > 1 else 0)
        cells = [fitz.Rect(a, y, b, y + 27.45) for a, b in zip(bounds, bounds[1:])]
        actual = [' '.join(page.get_text(clip=cell).split()) for cell in cells]
        expected = [''] * len(cells)
        if i < starters + reserves:
            player = 'Riya Shah' if index and i == 0 else names[i]
            pen = f'TEST{index or ""}{i+1:03}'
            phone = f'00000{index}{i+1:04}' if index or i else '0000000000'
            role = 'Captain' if i == 0 else 'Vice-Captain' if i == 1 else 'Reserve' if i >= starters else ''
            expected = [pen, player.upper(), phone, role]
            if index == 0:
                profile = {0: 'Dev_Test', 3: 'Kunal Test With A Long Profile Name'}.get(i, f'test_cricket_{i+1}')
                expected.insert(2, profile)
        assert actual == expected, (sport, i + 1, actual, expected)


for filename, count in [('outdoor-teams', 5), ('all-sports', 5), ('cricket', 1), ('cricket-team', 1)]:
    with fitz.open(root / f'sample-{filename}.pdf') as doc:
        pages = [p for p in doc if 'TEAM MEMBERS LIST' in p.get_text()]
        assert len(pages) == count, filename
        if filename in ['outdoor-teams', 'cricket-team']:
            assert len(doc) == count
        for i, page in enumerate(pages):
            check(page, i)
        print(filename, 'passed', count, 'team sheets')

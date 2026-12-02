"""Turn the designer's two PDFs into what the site needs.

    python scripts/build-puzzle.py 2026

Reads  puzzle/<year>/SeemotoJoulu<year>.pdf          (the empty puzzle)
       puzzle/<year>/private/SeemotoJoulu<year>-Ratkaisu.pdf  (the filled grid)
Writes site/images/ristikko<year>.webp / .jpg        (background, cropped to the frame)
       site/data/puzzle<year>.json                   (layout only: no letters)
       puzzle/<year>/private/solution.txt            (PUZZLE_SOLUTION value)

Needs poppler (pdftoppm, pdftotext -bbox) on PATH, Pillow and numpy.

The grid is found from the puzzle's ruled lines; the letters are read from the
solution PDF's text layer. Every cell that has a letter must be an empty
(white or pink) square in the puzzle image and every clue square must have no
letter, otherwise the script stops: that catches a shifted grid before it ships.
The red numbers 1..N in the puzzle mark the hidden solution word, in order.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DPI = 300
WEB_WIDTH = 2000


def run(*args):
    subprocess.run(args, check=True)


def words_with_boxes(pdf, tmp):
    out = Path(tmp) / (pdf.stem + ".html")
    run("pdftotext", "-bbox", str(pdf), str(out))
    pat = r'xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]+)<'
    return [(float(a), float(b), float(c), float(d), t)
            for a, b, c, d, t in re.findall(pat, out.read_text(encoding="utf8"))]


def cluster(values, tol):
    values = sorted(values)
    groups = [[values[0]]]
    for v in values[1:]:
        if v - groups[-1][-1] < tol:
            groups[-1].append(v)
        else:
            groups.append([v])
    return [sum(g) / len(g) for g in groups]


def ruled_lines(counts, threshold):
    runs = []
    for i, v in enumerate(counts):
        if v > threshold:
            if runs and i - runs[-1][-1] <= 2:
                runs[-1].append(i)
            else:
                runs.append([i])
    return [(sum(r) / len(r), len(r)) for r in runs]


def main(year):
    folder = ROOT / "puzzle" / year
    puzzle_pdf = folder / f"SeemotoJoulu{year}.pdf"
    solution_pdf = folder / "private" / f"SeemotoJoulu{year}-Ratkaisu.pdf"

    with tempfile.TemporaryDirectory() as tmp:
        # --- letters from the solution PDF
        letters = words_with_boxes(solution_pdf, tmp)
        xs = cluster([(a + c) / 2 for a, b, c, d, t in letters], 10)
        ys = cluster([(b + d) / 2 for a, b, c, d, t in letters], 10)
        cols, rows = len(xs), len(ys)
        solution = [[" "] * cols for _ in range(rows)]
        for a, b, c, d, t in letters:
            assert len(t) == 1, f"unexpected text in solution: {t!r}"
            i = min(range(cols), key=lambda k: abs(xs[k] - (a + c) / 2))
            j = min(range(rows), key=lambda k: abs(ys[k] - (b + d) / 2))
            assert solution[j][i] == " ", f"two letters in cell {i},{j}"
            solution[j][i] = t.upper()

        # --- grid geometry from the puzzle's ruled lines
        run("pdftoppm", "-r", str(DPI), "-png", "-singlefile", str(puzzle_pdf), str(Path(tmp) / "page"))
        page = Image.open(Path(tmp) / "page.png").convert("RGB")
        rgb = np.asarray(page).astype(int)
        dark = rgb.max(2) < 110
        height, width = dark.shape
        vertical = ruled_lines(dark.sum(0), height * 0.35)
        horizontal = ruled_lines(dark.sum(1), width * 0.35)
        frame_left, frame_right = vertical[0], vertical[-1]
        frame_top, frame_bottom = horizontal[0], horizontal[-1]
        # Thin lines between the thick frame are the cell borders.
        vx = [p for p, n in vertical[1:-1]]
        hy = [p for p, n in horizontal[1:-1]]
        # The grid's right/bottom edge is the frame itself.
        vx.append(frame_right[0])
        hy.append(frame_bottom[0])
        assert len(vx) == cols + 1, f"found {len(vx) - 1} columns in the image, {cols} in the solution"
        assert len(hy) == rows + 1, f"found {len(hy) - 1} rows in the image, {rows} in the solution"

        # --- cross-check: letter cells are empty squares in the image
        numbers = [w for w in words_with_boxes(puzzle_pdf, tmp) if re.fullmatch(r"\d{1,2}", w[4])]
        scale = DPI / 72
        mismatches = []
        for j in range(rows):
            for i in range(cols):
                cell = rgb[int(hy[j]) + 12:int(hy[j + 1]) - 12, int(vx[i]) + 12:int(vx[i + 1]) - 12]
                ink = ((cell.max(2) < 200) | ((cell.max(2) - cell.min(2)) > 90)).mean()
                empty = ink < 0.01
                has_letter = solution[j][i] != " "
                numbered = any(vx[i] <= (a + c) / 2 * scale < vx[i + 1] and hy[j] <= (b + d) / 2 * scale < hy[j + 1]
                               for a, b, c, d, t in numbers)
                if has_letter and not empty and not numbered:
                    mismatches.append(f"{i},{j} has letter {solution[j][i]} but is a clue square")
                # Blank squares without a letter are fine only outside the grid's
                # word area (illustration); report them so a human can look.
                if not has_letter and empty:
                    print(f"note: {i},{j} is blank in the image and has no letter (illustration?)")
        if mismatches:
            sys.exit("Grid mismatch:\n" + "\n".join(mismatches))

        # --- the hidden word: red numbers 1..N in order
        solution_cells = []
        for a, b, c, d, t in sorted(numbers, key=lambda w: int(w[4])):
            px, py = (a + c) / 2 * scale, (b + d) / 2 * scale
            i = next(k for k in range(cols) if vx[k] <= px < vx[k + 1])
            j = next(k for k in range(rows) if hy[k] <= py < hy[k + 1])
            assert solution[j][i] != " ", f"number {t} is not on a letter cell"
            solution_cells.append({"x": i, "y": j})
        assert [int(w[4]) for w in sorted(numbers, key=lambda w: int(w[4]))] == list(range(1, len(numbers) + 1))
        hidden_word = "".join(solution[c["y"]][c["x"]] for c in solution_cells)

        # --- background image, cropped to the outer frame
        pad = 6
        box = (int(frame_left[0] - frame_left[1] / 2 - pad), int(frame_top[0] - frame_top[1] / 2 - pad),
               int(frame_right[0] + frame_right[1] / 2 + pad), int(frame_bottom[0] + frame_bottom[1] / 2 + pad))
        crop = page.crop(box)
        cw, ch = crop.size
        web = crop.resize((WEB_WIDTH, round(ch * WEB_WIDTH / cw)), Image.LANCZOS)
        images = ROOT / "site" / "images"
        images.mkdir(parents=True, exist_ok=True)
        web.save(images / f"ristikko{year}.webp", quality=84, method=6)
        web.save(images / f"ristikko{year}.jpg", quality=86, optimize=True, progressive=True)
        # Share preview (Open Graph): the top of the puzzle.
        og = crop.crop((0, 0, cw, round(cw / 1.91))).resize((1200, 628), Image.LANCZOS)
        og.save(images / f"og{year}.jpg", quality=85, optimize=True)

    # --- words: runs of 2+ letters (squares between clues)
    cells = [{"x": i, "y": j} for j in range(rows) for i in range(cols) if solution[j][i] != " "]
    is_letter = lambda i, j: 0 <= i < cols and 0 <= j < rows and solution[j][i] != " "
    words = []
    for direction, (dx, dy) in (("across", (1, 0)), ("down", (0, 1))):
        for j in range(rows):
            for i in range(cols):
                if is_letter(i, j) and not is_letter(i - dx, j - dy):
                    n = 0
                    while is_letter(i + n * dx, j + n * dy):
                        n += 1
                    if n >= 2:
                        words.append({"startX": i, "startY": j, "length": n, "direction": direction})

    layout = {
        "year": int(year),
        "cols": cols,
        "rows": rows,
        "image": {"webp": f"images/ristikko{year}.webp", "jpg": f"images/ristikko{year}.jpg",
                  "width": cw, "height": ch},
        # Grid rectangle as fractions of the cropped image.
        "grid": {"left": (vx[0] - box[0]) / cw, "top": (hy[0] - box[1]) / ch,
                 "width": (vx[-1] - vx[0]) / cw, "height": (hy[-1] - hy[0]) / ch},
        "cells": cells,
        "words": words,
        "solutionCells": solution_cells,
    }
    data = ROOT / "site" / "data"
    data.mkdir(parents=True, exist_ok=True)
    (data / f"puzzle{year}.json").write_text(json.dumps(layout, indent=1), encoding="utf8")

    encoded = "/".join("".join(c if c != " " else "." for c in row) for row in solution)
    (folder / "private" / "solution.txt").write_text(encoded + "\n", encoding="utf8")

    print(f"{cols}x{rows} grid, {len(cells)} letter cells, {len(words)} words")
    print(f"hidden word ({len(solution_cells)} letters): {hidden_word}")
    print(f"PUZZLE_SOLUTION written to puzzle/{year}/private/solution.txt")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "2026")

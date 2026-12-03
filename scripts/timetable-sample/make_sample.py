"""Render a realistic Russian school timetable to PNG for OCR testing."""
from PIL import Image, ImageDraw, ImageFont
import sys

FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
DAYS = [
    ("ПОНЕДЕЛЬНИК", [
        (1, "08:30-09:15", "Алгебра", "214", "Иванова М. П."),
        (2, "09:25-10:10", "Русский язык", "105", "Петрова А. С."),
        (3, "10:30-11:15", "Физика", "301", "Сидоров В. Н."),
        (4, "11:35-12:20", "История", "207", "Кузнецова Е. В."),
        (5, "12:30-13:15", "Физкультура", "спортзал", "Морозов Д. И."),
    ]),
    ("ВТОРНИК", [
        (1, "08:30-09:15", "Геометрия", "214", "Иванова М. П."),
        (2, "09:25-10:10", "Литература", "105", "Петрова А. С."),
        (3, "10:30-11:15", "Английский язык", "312", "Смирнова О. Л."),
        (4, "11:35-12:20", "Биология", "209", "Волкова Н. А."),
    ]),
    ("СРЕДА", [
        (1, "08:30-09:15", "Химия", "303", "Соколов П. Р."),
        (2, "09:25-10:10", "Алгебра", "214", "Иванова М. П."),
        (3, "10:30-11:15", "География", "211", "Лебедева Т. Г."),
        (4, "11:35-12:20", "Информатика", "401", "Новиков С. А."),
    ]),
    ("ЧЕТВЕРГ", [
        (1, "08:30-09:15", "Русский язык", "105", "Петрова А. С."),
        (2, "09:25-10:10", "Обществознание", "207", "Кузнецова Е. В."),
        (3, "10:30-11:15", "Физика", "301", "Сидоров В. Н."),
    ]),
    ("ПЯТНИЦА", [
        (1, "08:30-09:15", "Английский язык", "312", "Смирнова О. Л."),
        (2, "09:25-10:10", "Геометрия", "214", "Иванова М. П."),
        (3, "10:30-11:15", "Музыка", "115", "Орлова И. Б."),
    ]),
]

def main(out):
    font = ImageFont.truetype(FONT, 26)
    bold = ImageFont.truetype(BOLD, 30)
    head = ImageFont.truetype(BOLD, 24)
    cols = [40, 100, 300, 640, 790]
    width = 1150
    rows = sum(len(d[1]) + 2 for d in DAYS)
    height = 140 + rows * 46
    img = Image.new("RGB", (width, height), "white")
    d = ImageDraw.Draw(img)
    d.text((40, 30), "Расписание уроков 7 «Б» класса", font=ImageFont.truetype(BOLD, 36), fill="black")
    y = 100
    for name, lessons in DAYS:
        d.text((40, y), name, font=bold, fill="black")
        y += 46
        for i, title in enumerate(["№", "Время", "Предмет", "Каб.", "Учитель"]):
            d.text((cols[i], y), title, font=head, fill=(60, 60, 60))
        d.line((30, y + 38, width - 30, y + 38), fill=(120, 120, 120), width=2)
        y += 46
        for num, time, subject, room, teacher in lessons:
            for i, value in enumerate([str(num), time, subject, room, teacher]):
                d.text((cols[i], y), value, font=font, fill="black")
            d.line((30, y + 38, width - 30, y + 38), fill=(200, 200, 200), width=1)
            y += 46
        y += 10
    img.save(out)

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "sample-timetable.png")

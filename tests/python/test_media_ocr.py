import importlib.util
import unittest
from pathlib import Path


spec = importlib.util.spec_from_file_location("media", Path(__file__).resolve().parents[2] / "scripts/media.py")
media = importlib.util.module_from_spec(spec)
spec.loader.exec_module(media)


def cell(text, x, y, score=0.95):
    right = x + len(text) * 15
    return [[x, y], [right, y], [right, y + 20], [x, y + 20]], text, score


class OcrLayoutTest(unittest.TestCase):
    def test_clocks_and_no_changes_to_words(self):
        self.assertEqual(media._clean_ocr_line("O9:3O-l4：OO"), "09:30-14：00")
        self.assertEqual(media._clean_ocr_line("2O26年12月l8日"), "2026年12月18日")
        self.assertEqual(media._clean_ocr_line("AI 项目 iOS A1O-B https://example.org"), "AI 项目 iOS A1O-B https://example.org")

    def test_table_rows_preserve_time_title_and_room(self):
        items = [cell("主楼302", 820, 85), cell("时间", 22, 10), cell("课程", 430, 12),
                 cell("地点", 820, 11), cell("10:00-11:30", 22, 86), cell("大学英语", 430, 87),
                 cell("高等数学", 430, 50), cell("08:30-09:30", 22, 51), cell("教三201", 820, 49)]
        self.assertEqual(media._reconstruct_ocr_lines(items),
                         "时间 课程 地点\n08:30-09:30 高等数学 教三201\n10:00-11:30 大学英语 主楼302")

    def test_label_pair_and_separate_columns(self):
        items = [cell("会议地点：", 10, 10), cell("主楼 A302", 440, 11),
                 cell("跳过", 120, 55, 0.25), cell("常见问题", 10, 54), cell("帮助", 510, 53)]
        self.assertEqual(media._reconstruct_ocr_lines(items), "会议地点： 主楼 A302\n常见问题\n帮助")


if __name__ == "__main__":
    unittest.main()

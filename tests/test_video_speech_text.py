"""How a narration line is turned into speech: symbols and units as words, one sentence at a time, with a person's rests."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "video"))

from speech_text import REST_AFTER, REST_AFTER_PARAGRAPH, sentences, spoken  # noqa: E402


class SpokenTest(unittest.TestCase):
    def test_units_after_numbers_are_written_out(self) -> None:
        self.assertEqual(spoken("A 40 mm tube."), "A 40 millimetres tube.")
        self.assertEqual(spoken("It needs 87.7 N·m."), "It needs 87.7 newton metres.")
        self.assertEqual(spoken("24 V and 6.5 A."), "24 volts and 6.5 amps.")
        self.assertEqual(spoken("41.4 N/mm² against 70 N/mm²."), "41.4 newtons per square millimetre against 70 newtons per square millimetre.")
        self.assertEqual(spoken("It weighs 850 g, 5 %."), "It weighs 850 grams, 5 percent.")

    def test_one_is_not_plural(self) -> None:
        self.assertEqual(spoken("1 mm and 1 s."), "1 millimetre and 1 second.")
        self.assertEqual(spoken("1 rpm, 1 N/mm², 1 N·m and 1 °C."), "1 revolution per minute, 1 newton per square millimetre, 1 newton metre and 1 degree Celsius.")
        self.assertEqual(spoken("1 Hz and 2 rpm."), "1 hertz and 2 revolutions per minute.")

    def test_a_letter_after_a_word_is_not_a_unit(self) -> None:
        self.assertEqual(spoken("Link 1 holds. Option A is fine. Rev 2 Not ready."), "Link 1 holds. Option A is fine. Rev 2 Not ready.")

    def test_symbols_become_words(self) -> None:
        self.assertEqual(spoken("A 2:1 gear."), "A 2 to 1 gear.")
        self.assertEqual(spoken("A 100 x 80 plate."), "A 100 by 80 plate.")
        self.assertEqual(spoken("Pick A -> B & C."), "Pick A to B and C.")
        self.assertEqual(spoken("It's ~3 turns, +/- 1."), "It's about 3 turns, plus or minus 1.")

    def test_brackets_colons_and_semicolons_are_not_read_out(self) -> None:
        said = spoken("It holds (with room to spare): the stress; the wall.")
        for mark in "()[]:;":
            self.assertNotIn(mark, said)
        self.assertEqual(spoken("e.g. a tube, i.e. hollow."), "for example a tube, that is hollow.")

    def test_no_long_dash_survives(self) -> None:
        self.assertNotIn("\u2014", spoken("A tube \u2014 hollow."))


class SentencesTest(unittest.TestCase):
    def test_a_line_is_cut_into_sentences_that_keep_their_own_words(self) -> None:
        cut = sentences("Here's an arm. The upper arm is 316 mm. Is that long? Yes!")
        self.assertEqual([part["text"] for part in cut], ["Here's an arm.", "The upper arm is 316 mm.", "Is that long?", "Yes!"])
        self.assertEqual(cut[1]["said"], "The upper arm is 316 millimetres.")

    def test_a_decimal_is_not_the_end_of_a_sentence(self) -> None:
        self.assertEqual([part["text"] for part in sentences("That's 2.5 millimetres. It saves 57 grams.")], ["That's 2.5 millimetres.", "It saves 57 grams."])

    def test_the_rest_depends_on_how_the_sentence_ended(self) -> None:
        cut = sentences("One. Two? Three! Four.")
        self.assertEqual([part["rest"] for part in cut], [REST_AFTER["."], REST_AFTER["?"], REST_AFTER["!"], 0.0])

    def test_a_new_paragraph_rests_longer_and_the_last_sentence_not_at_all(self) -> None:
        cut = sentences("One.\n\nTwo. Three.")
        self.assertEqual([part["rest"] for part in cut], [REST_AFTER_PARAGRAPH, REST_AFTER["."], 0.0])

    def test_an_empty_line_has_no_sentences(self) -> None:
        self.assertEqual(sentences("  \n "), [])


if __name__ == "__main__":
    unittest.main()

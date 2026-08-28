import { describe, it, expect } from 'vitest';
import { parsePlainText, TextParseError } from './plaintext';

describe('parsePlainText', () => {
  it('passes through valid UTF-8 text', () => {
    expect(parsePlainText(Buffer.from('Our refund policy allows 30 days.', 'utf8')).text).toBe(
      'Our refund policy allows 30 days.',
    );
  });

  it('preserves non-ASCII UTF-8 content', () => {
    const text = 'Política de reembolso: até 30 dias, sem exceções.';
    expect(parsePlainText(Buffer.from(text, 'utf8')).text).toBe(text);
  });

  it('rejects empty content', () => {
    try {
      parsePlainText(Buffer.from('   \n  '));
      expect.unreachable();
    } catch (error) {
      expect((error as TextParseError).reason).toBe('malformed_input');
    }
  });

  it('rejects content that is not valid UTF-8', () => {
    const invalid = Buffer.from([0xff, 0xfe, 0xfd, 0xfc, 0x00, 0xff, 0xfe]);
    try {
      parsePlainText(invalid);
      expect.unreachable();
    } catch (error) {
      expect((error as TextParseError).reason).toBe('malformed_input');
    }
  });
});

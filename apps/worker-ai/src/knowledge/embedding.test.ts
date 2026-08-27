import { MockIntelligenceProvider, ProviderError } from '@vyra/providers';
import { describe, it, expect } from 'vitest';
import { embedChunks, EmbeddingFailedError } from './embedding';

describe('embedChunks — P9.04', () => {
  it('AC-1 — embeds through the provider port, deterministically', async () => {
    const provider = new MockIntelligenceProvider();
    const vectors = await embedChunks({
      provider,
      model: 'mock-embedding-v1',
      texts: ['alpha', 'beta'],
      expectedDimensions: 8,
    });
    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toHaveLength(8);

    // Determinism (AC-4's precondition): same input, same output.
    const again = await embedChunks({
      provider,
      model: 'mock-embedding-v1',
      texts: ['alpha', 'beta'],
      expectedDimensions: 8,
    });
    expect(again).toEqual(vectors);
  });

  it('AC-2 — the model identifier is a passed-in configuration value, not a literal here', async () => {
    const provider = new MockIntelligenceProvider();
    const spy = { role: '' };
    const wrapped = {
      complete: provider.complete.bind(provider),
      embed: async (request: Parameters<typeof provider.embed>[0]) => {
        spy.role = request.role;
        return provider.embed(request);
      },
    };
    await embedChunks({ provider: wrapped, model: 'configured-model-xyz', texts: ['x'], expectedDimensions: 8 });
    expect(spy.role).toBe('configured-model-xyz');
  });

  it('AC-3 — a provider failure is reclassified with its retryability preserved', async () => {
    const provider = new MockIntelligenceProvider({ scenario: 'unavailable' });
    try {
      await embedChunks({ provider, model: 'm', texts: ['x'], expectedDimensions: 8 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EmbeddingFailedError);
      const failure = error as EmbeddingFailedError;
      expect(failure.reason).toBe('embedding_provider_unavailable');
      expect(failure.retryable).toBe(true);
      expect(failure.cause).toBeInstanceOf(ProviderError);
    }
  });

  it('a non-retryable provider failure is classified as such', async () => {
    const provider = new MockIntelligenceProvider({ scenario: 'authentication' });
    try {
      await embedChunks({ provider, model: 'm', texts: ['x'], expectedDimensions: 8 });
      expect.unreachable();
    } catch (error) {
      expect((error as EmbeddingFailedError).retryable).toBe(false);
    }
  });

  it('AC-4 — a dimension mismatch is detected before any row is written', async () => {
    const provider = { complete: async () => ({ text: '' }), embed: async () => [[1, 2, 3]] };
    try {
      await embedChunks({ provider, model: 'm', texts: ['x'], expectedDimensions: 8 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EmbeddingFailedError);
      expect((error as EmbeddingFailedError).reason).toBe('embedding_dimension_mismatch');
    }
  });
});

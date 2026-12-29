import { describe, expect, it } from 'vitest';
import { buildCssVariables, dcColors, dcComponents, dcTheme } from './index';

describe('@dc/ui-tokens DeliveryCaptain Design System', () => {
  it('matches the exact approved DeliveryCaptain hex palette', () => {
    expect(dcColors.navy).toBe('#173B57');
    expect(dcColors.coral).toBe('#FF7043');
    expect(dcColors.white).toBe('#FFFFFF');
    expect(dcColors.softGrey).toBe('#F5F7FA');
    expect(dcColors.success).toBe('#249B65');
  });

  it('enforces accessible rider touch targets and CSS variable generation', () => {
    expect(dcComponents.button.minHeightRiderPrimary).toBeGreaterThanOrEqual(52);
    expect(dcComponents.button.minHeightRiderSecondary).toBeGreaterThanOrEqual(48);
    const vars = buildCssVariables();
    expect(vars['--dc-navy']).toBe('#173B57');
    expect(vars['--dc-coral']).toBe('#FF7043');
    expect(dcTheme.colors.softGrey).toBe('#F5F7FA');
  });
});

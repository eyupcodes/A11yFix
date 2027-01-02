import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AnthropicRemediationProvider,
  CustomRemediationProvider,
  generateHeuristicFix,
  generateReportRemediationPlan,
  generateUnifiedDiff,
  getRemediationProvider,
  OpenAiRemediationProvider,
} from './index.js';
import type { AccessibilityReport, Finding } from './types.js';

describe('remediation-diff', () => {
  it('returns empty string when original and modified are identical', () => {
    expect(generateUnifiedDiff('<div />', '<div />')).toBe('');
  });

  it('generates standard unified diff for single line changes', () => {
    const diff = generateUnifiedDiff(
      '<img src="test.jpg">',
      '<img src="test.jpg" alt="Test">',
    );
    expect(diff).toContain('--- a/element');
    expect(diff).toContain('+++ b/element');
    expect(diff).toContain('-<img src="test.jpg">');
    expect(diff).toContain('+<img src="test.jpg" alt="Test">');
  });

  it('preserves matching leading and trailing lines', () => {
    const orig = '<div>\n  <span>Hello</span>\n</div>';
    const mod = '<div>\n  <span>World</span>\n</div>';
    const diff = generateUnifiedDiff(orig, mod);
    expect(diff).toContain(' <div>');
    expect(diff).toContain('-  <span>Hello</span>');
    expect(diff).toContain('+  <span>World</span>');
    expect(diff).toContain(' </div>');
  });
});

describe('remediation-heuristics', () => {
  function makeFinding(
    ruleId: string,
    html: string,
    extra: Partial<Finding> = {},
  ): Finding {
    return {
      ruleId,
      severity: 'serious',
      wcag: {
        criteria: ['1.1.1'],
        level: 'A',
        version: '2.0',
        isBestPractice: false,
      },
      description: 'Rule description',
      help: 'Rule help message',
      nodes: [
        { html, target: ['selector'], failureSummary: 'Fix this element' },
      ],
      nodeCount: 1,
      remediation: {
        summary: 'Add accessible attribute',
        details: 'More info',
        helpUrl: 'https://dequeuniversity.com',
      },
      ...extra,
    };
  }

  it('fixes image-alt with contextual keywords and tags', () => {
    const logoFinding = makeFinding(
      'image-alt',
      '<img src="/assets/logo.png">',
    );
    const logoPatch = generateHeuristicFix(logoFinding, logoFinding.nodes[0]!);
    expect(logoPatch.fixedCode).toContain('alt="Company logo"');
    expect(logoPatch.confidence).toBe('high');

    const avatarFinding = makeFinding(
      'image-alt',
      '<img src="/static/user-avatar.jpg">',
    );
    const avatarPatch = generateHeuristicFix(
      avatarFinding,
      avatarFinding.nodes[0]!,
    );
    expect(avatarPatch.fixedCode).toContain('alt="User profile picture"');

    const bannerFinding = makeFinding(
      'image-alt',
      '<img src="/static/hero-banner.jpg">',
    );
    const bannerPatch = generateHeuristicFix(
      bannerFinding,
      bannerFinding.nodes[0]!,
    );
    expect(bannerPatch.fixedCode).toContain('alt="Hero banner"');

    const inputImg = makeFinding(
      'input-image-alt',
      '<input type="image" src="btn.png">',
    );
    const inputPatch = generateHeuristicFix(inputImg, inputImg.nodes[0]!);
    expect(inputPatch.fixedCode).toContain('alt="Submit"');
  });

  it('adds alt instead of rewriting a look-alike data-alt attribute', () => {
    const finding = makeFinding(
      'image-alt',
      '<img data-alt="keep" src="/assets/logo.png">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('data-alt="keep"');
    expect(patch.fixedCode).toContain('<img alt="Company logo"');
  });

  it('replaces an existing alt attribute even when data-alt precedes it', () => {
    const finding = makeFinding(
      'image-alt',
      '<img data-alt="keep" alt="" src="/assets/logo.png">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('data-alt="keep"');
    expect(patch.fixedCode).toContain(' alt="Company logo"');
    expect(patch.fixedCode).not.toContain('alt=""');
  });

  it('adds title to an iframe with a look-alike data-title attribute', () => {
    const finding = makeFinding(
      'frame-title',
      '<iframe data-title="keep" src="a.html"></iframe>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('data-title="keep"');
    expect(patch.fixedCode).toContain(
      '<iframe title="Embedded content description"',
    );
  });

  it('adds lang without overwriting xml:lang on the html element', () => {
    const finding = makeFinding('html-has-lang', '<html xml:lang="fr">');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe('<html lang="en" xml:lang="fr">');
  });

  it('formats React JSX for image-alt', () => {
    const finding = makeFinding(
      'image-alt',
      '<img class="img-fluid" src="pic.jpg">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!, 'react');
    expect(patch.fixedCode).toContain('className="img-fluid"');
    expect(patch.fixedCode).toContain('alt="Image description"');
    expect(patch.fixedCode).toContain('/>');
  });

  it('fixes button-name by injecting aria-label', () => {
    const finding = makeFinding(
      'button-name',
      '<button class="icon-btn"><svg></svg></button>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('aria-label="Action description"');
    expect(patch.diff).toContain('+<button aria-label="Action description"');
  });

  it('adds aria-label instead of rewriting a look-alike data-aria-label', () => {
    const cases: [string, string, string][] = [
      ['button-name', '<button data-aria-label="keep"></button>', 'button'],
      ['link-name', '<a data-aria-label="keep" href="/"></a>', 'a'],
      ['label', '<input data-aria-label="keep" type="text">', 'input'],
    ];
    for (const [ruleId, html, tag] of cases) {
      const finding = makeFinding(ruleId, html);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!);
      expect(patch.fixedCode).toContain('data-aria-label="keep"');
      expect(patch.fixedCode).toMatch(new RegExp(`<${tag} aria-label="`));
    }
  });

  it('replaces the real aria-label even when data-aria-label precedes it', () => {
    const finding = makeFinding(
      'button-name',
      '<button data-aria-label="keep" aria-label="">X</button>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<button data-aria-label="keep" aria-label="Action description">X</button>',
    );
  });

  it('fixes link-name by injecting aria-label', () => {
    const finding = makeFinding('link-name', '<a href="/cart"><svg></svg></a>');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('aria-label="Destination description"');
  });

  it('fixes color-contrast by adjusting foreground color', () => {
    const finding = makeFinding(
      'color-contrast',
      '<p style="color: #ccc;">Light gray text</p>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('color: #1a1a1a');
  });

  it('color-contrast fix rewrites the color declaration, not background-color', () => {
    const finding = makeFinding(
      'color-contrast',
      '<p style="background-color: #fff; color: #777;">Gray text</p>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<p style="background-color: #fff; color: #1a1a1a;">Gray text</p>',
    );
  });

  it('color-contrast fix replaces non-hex colors and ignores data-style', () => {
    const rgb = makeFinding(
      'color-contrast',
      '<p style="color: rgb(200, 200, 200)">Light</p>',
    );
    expect(generateHeuristicFix(rgb, rgb.nodes[0]!).fixedCode).toBe(
      '<p style="color: #1a1a1a">Light</p>',
    );

    const named = makeFinding(
      'color-contrast',
      '<p data-style="color: red" style=\'COLOR : silver; margin: 0\'>Light</p>',
    );
    expect(generateHeuristicFix(named, named.nodes[0]!).fixedCode).toBe(
      '<p data-style="color: red" style=\'color: #1a1a1a; margin: 0\'>Light</p>',
    );
  });

  it('color-contrast fix adds a color when the style only sets background-color', () => {
    const finding = makeFinding(
      'color-contrast',
      '<p style="background-color: #fff">Text</p>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<p style="color: #1a1a1a; background-color: #fff">Text</p>',
    );
  });

  it('fixes html-has-lang by adding lang attribute', () => {
    const finding = makeFinding('html-has-lang', '<html>');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe('<html lang="en">');
  });

  it('fixes meta-viewport by removing user-scalable and maximum-scale', () => {
    const finding = makeFinding(
      'meta-viewport',
      '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
    );
    expect(patch.confidence).toBe('high');
  });

  it('handles semicolons, single quotes and meta-viewport-large', () => {
    const finding = makeFinding(
      'meta-viewport-large',
      "<meta name='viewport' content='width=device-width; Maximum-Scale = 2'>",
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      "<meta name='viewport' content='width=device-width'>",
    );
  });

  it('falls back to a default viewport when only zoom limits are set', () => {
    const finding = makeFinding(
      'meta-viewport',
      '<meta name="viewport" content="user-scalable=no">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
    );
  });

  it('gives low-confidence guidance for a viewport without content', () => {
    const finding = makeFinding('meta-viewport', '<meta name="viewport">');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.confidence).toBe('low');
    expect(patch.fixedCode).toContain('a11yfix [meta-viewport]');
  });

  it('fixes meta-refresh by setting the delay to 0 and keeping the url', () => {
    const finding = makeFinding(
      'meta-refresh',
      '<meta http-equiv="refresh" content="5; url=/next">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<meta http-equiv="refresh" content="0; url=/next">',
    );
    expect(patch.confidence).toBe('medium');
  });

  it('handles a bare delay and single quotes when fixing meta-refresh', () => {
    const bare = makeFinding(
      'meta-refresh',
      "<meta http-equiv='refresh' content='30'>",
    );
    expect(generateHeuristicFix(bare, bare.nodes[0]!).fixedCode).toBe(
      "<meta http-equiv='refresh' content='0'>",
    );
    const comma = makeFinding(
      'meta-refresh',
      '<meta http-equiv="refresh" content="10, url=https://example.com/">',
    );
    expect(generateHeuristicFix(comma, comma.nodes[0]!).fixedCode).toBe(
      '<meta http-equiv="refresh" content="0; url=https://example.com/">',
    );
  });

  it('fixes the content attribute, not a look-alike, for meta-refresh and viewport', () => {
    const refresh = makeFinding(
      'meta-refresh',
      '<meta data-content="5" http-equiv="refresh" content="5">',
    );
    expect(generateHeuristicFix(refresh, refresh.nodes[0]!).fixedCode).toBe(
      '<meta data-content="5" http-equiv="refresh" content="0">',
    );
    const viewport = makeFinding(
      'meta-viewport',
      '<meta data-content="width=device-width, user-scalable=no" name="viewport" content="width=device-width, user-scalable=no">',
    );
    expect(generateHeuristicFix(viewport, viewport.nodes[0]!).fixedCode).toBe(
      '<meta data-content="width=device-width, user-scalable=no" name="viewport" content="width=device-width">',
    );
  });

  it('keeps $ sequences in a meta-refresh url literal', () => {
    const finding = makeFinding(
      'meta-refresh',
      '<meta http-equiv="refresh" content="5; url=/a$&b">',
    );
    expect(generateHeuristicFix(finding, finding.nodes[0]!).fixedCode).toBe(
      '<meta http-equiv="refresh" content="0; url=/a$&b">',
    );
  });

  it('gives low-confidence guidance for a meta-refresh without content', () => {
    const finding = makeFinding('meta-refresh', '<meta http-equiv="refresh">');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.confidence).toBe('low');
    expect(patch.fixedCode).toContain('a11yfix [meta-refresh]');
  });

  it('fixes an invalid lang by correcting the tag or naming the language', () => {
    const cases: Array<[string, string, string]> = [
      ['html-lang-valid', '<html lang="en_US">', '<html lang="en-US">'],
      ['html-lang-valid', '<html lang="TR-tr">', '<html lang="tr-TR">'],
      ['html-lang-valid', "<html lang='Turkish'>", "<html lang='tr'>"],
      [
        'valid-lang',
        '<p lang="zh_hans_cn">Merhaba</p>',
        '<p lang="zh-Hans-CN">Merhaba</p>',
      ],
      ['valid-lang', '<p lang=" english ">Hi</p>', '<p lang="en">Hi</p>'],
    ];
    for (const [ruleId, html, expected] of cases) {
      const finding = makeFinding(ruleId, html);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!);
      expect(patch.fixedCode).toBe(expected);
      expect(patch.confidence).toBe('medium');
    }
  });

  it('changes the real lang attribute, not xml:lang or data-lang', () => {
    const finding = makeFinding(
      'html-lang-valid',
      '<html xml:lang="en_US" data-lang="en_US" lang="en_US">',
    );
    expect(generateHeuristicFix(finding, finding.nodes[0]!).fixedCode).toBe(
      '<html xml:lang="en_US" data-lang="en_US" lang="en-US">',
    );
  });

  it('keeps low-confidence guidance when an invalid lang has no safe fix', () => {
    for (const html of [
      '<html lang="klingon-ish value">',
      '<html lang="xx">',
      '<html lang="en-US">',
      '<html>',
    ]) {
      const finding = makeFinding('html-lang-valid', html);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!);
      expect(patch.confidence).toBe('low');
      expect(patch.fixedCode).toContain('a11yfix [html-lang-valid]');
    }
  });

  it('fixes lang written with spaces around = or without quotes', () => {
    const spaced = makeFinding('html-lang-valid', '<html lang = "en_US">');
    expect(generateHeuristicFix(spaced, spaced.nodes[0]!).fixedCode).toBe(
      '<html lang="en-US">',
    );
    const bare = makeFinding('html-lang-valid', '<html lang=tr_TR>');
    expect(generateHeuristicFix(bare, bare.nodes[0]!).fixedCode).toBe(
      '<html lang=tr-TR>',
    );
  });

  it('does not edit lang-like text inside another attribute value', () => {
    const finding = makeFinding(
      'valid-lang',
      '<p data-note="x lang=\'Turkish\'" lang="en_US">Hi</p>',
    );
    expect(generateHeuristicFix(finding, finding.nodes[0]!).fixedCode).toBe(
      '<p data-note="x lang=\'Turkish\'" lang="en-US">Hi</p>',
    );
  });

  it('keeps guidance for inherited object keys and malformed tags', () => {
    for (const value of [
      'constructor',
      '__proto__',
      'toString',
      'en_12',
      'en-US_CA',
      'en-US-x-a',
    ]) {
      const finding = makeFinding('html-lang-valid', `<html lang="${value}">`);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!);
      expect(patch.confidence).toBe('low');
      expect(patch.fixedCode).toContain('a11yfix [html-lang-valid]');
    }
  });

  it('fixes tabindex by resetting a positive value to 0', () => {
    const finding = makeFinding(
      'tabindex',
      '<div tabindex="5" id="a">Menu</div>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe('<div tabindex="0" id="a">Menu</div>');
    expect(patch.confidence).toBe('medium');
  });

  it('keeps single quotes and ignores data-tabindex when fixing tabindex', () => {
    const finding = makeFinding(
      'tabindex',
      "<a data-tabindex='9' href='/x' tabindex='12'>Go</a>",
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      "<a data-tabindex='9' href='/x' tabindex='0'>Go</a>",
    );
  });

  it('resets the tabindex attribute even when data-tabindex has the same value', () => {
    const finding = makeFinding(
      'tabindex',
      "<div data-tabindex='5' tabindex='5'>Menu</div>",
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      "<div data-tabindex='5' tabindex='0'>Menu</div>",
    );
  });

  it('emits tabIndex={0} for React, also from a JSX expression', () => {
    for (const html of [
      '<div tabIndex={3}>x</div>',
      '<div tabindex="3">x</div>',
    ]) {
      const finding = makeFinding('tabindex', html);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!, 'react');
      expect(patch.fixedCode).toBe('<div tabIndex={0}>x</div>');
    }
  });

  it('gives low-confidence guidance for tabindex without a numeric value', () => {
    const finding = makeFinding('tabindex', '<div data-tabindex="4">x</div>');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.confidence).toBe('low');
    expect(patch.fixedCode).toContain('a11yfix [tabindex]');
  });

  it('fixes input-button-name by adding a value based on the input type', () => {
    const submit = makeFinding(
      'input-button-name',
      '<input type="submit" class="go">',
    );
    const patch = generateHeuristicFix(submit, submit.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<input value="Submit" type="submit" class="go">',
    );
    expect(patch.confidence).toBe('medium');

    const reset = makeFinding('input-button-name', "<input type='reset'>");
    expect(generateHeuristicFix(reset, reset.nodes[0]!).fixedCode).toBe(
      '<input value="Reset" type=\'reset\'>',
    );

    const button = makeFinding('input-button-name', '<input type="button">');
    expect(generateHeuristicFix(button, button.nodes[0]!).fixedCode).toBe(
      '<input value="Button" type="button">',
    );
  });

  it('replaces an empty value for input-button-name and ignores data-value', () => {
    const finding = makeFinding(
      'input-button-name',
      '<input type="submit" data-value="Go" value="  ">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<input type="submit" data-value="Go" value="Submit">',
    );
  });

  it('keeps the quote style and closes the tag for input-button-name in React', () => {
    const finding = makeFinding('input-button-name', '<input type="submit">');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!, 'react');
    expect(patch.fixedCode).toBe('<input value="Submit" type="submit" />');
  });

  it('gives guidance for input-button-name when the snippet is not an input', () => {
    const finding = makeFinding('input-button-name', '<button></button>');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.confidence).toBe('low');
    expect(patch.fixedCode).toContain('a11yfix [input-button-name]');
  });

  it('fixes scrollable-region-focusable by adding tabindex="0"', () => {
    const finding = makeFinding(
      'scrollable-region-focusable',
      '<div class="log" style="overflow:auto;height:80px">Lines</div>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<div tabindex="0" class="log" style="overflow:auto;height:80px">Lines</div>',
    );
    expect(patch.confidence).toBe('medium');
    expect(patch.diff).toContain('tabindex="0"');
  });

  it('turns a negative tabindex into 0 for scrollable regions and keeps the quotes', () => {
    const finding = makeFinding(
      'scrollable-region-focusable',
      "<pre data-tabindex='-1' tabindex='-1'>code</pre>",
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      "<pre data-tabindex='-1' tabindex='0'>code</pre>",
    );
  });

  it('emits tabIndex={0} for scrollable regions in React', () => {
    const plain = makeFinding(
      'scrollable-region-focusable',
      '<section class="feed">x</section>',
    );
    expect(
      generateHeuristicFix(plain, plain.nodes[0]!, 'react').fixedCode,
    ).toBe('<section tabIndex={0} className="feed">x</section>');

    const negative = makeFinding(
      'scrollable-region-focusable',
      '<div tabIndex={-1}>x</div>',
    );
    expect(
      generateHeuristicFix(negative, negative.nodes[0]!, 'react').fixedCode,
    ).toBe('<div tabIndex={0}>x</div>');
  });

  it('gives guidance for a scrollable region that is already focusable', () => {
    const finding = makeFinding(
      'scrollable-region-focusable',
      '<div tabindex="0">x</div>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.confidence).toBe('low');
    expect(patch.fixedCode).toContain('a11yfix [scrollable-region-focusable]');
  });

  it('fixes document-title by adding title tag in head', () => {
    const finding = makeFinding(
      'document-title',
      '<head><meta charset="utf-8"></head>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('<title>Descriptive Page Title</title>');
  });

  it('replaces a multi-line or attributed title instead of adding a second one', () => {
    for (const html of [
      '<head>\n<title>\n  \n</title></head>',
      '<head><title id="t"></title></head>',
      '<head><TITLE>Old</TITLE></head>',
    ]) {
      const finding = makeFinding('document-title', html);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!);
      expect(patch.fixedCode.match(/<title/gi)).toHaveLength(1);
      expect(patch.fixedCode).toContain(
        '<title>Descriptive Page Title</title></head>',
      );
    }
  });

  it('keeps the attributes of <head> when adding a title', () => {
    const finding = makeFinding(
      'document-title',
      '<head class="x" data-theme="dark"><meta charset="utf-8"></head>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(
      '<head class="x" data-theme="dark">\n  <title>Descriptive Page Title</title><meta charset="utf-8"></head>',
    );
  });

  it('fixes label by associating label element or aria-label', () => {
    const inputWithId = makeFinding(
      'label',
      '<input type="text" id="username">',
    );
    const patch = generateHeuristicFix(inputWithId, inputWithId.nodes[0]!);
    expect(patch.fixedCode).toContain(
      '<label for="username">Input Label</label>',
    );

    const reactPatch = generateHeuristicFix(
      inputWithId,
      inputWithId.nodes[0]!,
      'react',
    );
    expect(reactPatch.fixedCode).toContain('htmlFor="username"');

    const inputWithoutId = makeFinding('label', '<input type="email">');
    const patchNoId = generateHeuristicFix(
      inputWithoutId,
      inputWithoutId.nodes[0]!,
    );
    expect(patchNoId.fixedCode).toContain('aria-label="Input label"');
  });

  it('adds an aria-label to select and textarea controls without an id', () => {
    for (const [ruleId, html, tag] of [
      ['label', '<textarea name="note"></textarea>', 'textarea'],
      [
        'label',
        '<select name="country"><option>TR</option></select>',
        'select',
      ],
      ['select-name', '<select name="size"></select>', 'select'],
    ] as const) {
      const finding = makeFinding(ruleId, html);
      const patch = generateHeuristicFix(finding, finding.nodes[0]!);
      expect(patch.fixedCode).toContain(`<${tag} aria-label="Input label"`);
      expect(patch.fixedCode).not.toBe(html);
      expect(patch.changes[0]).toContain(`to ${tag} element`);
      expect(patch.confidence).toBe('high');
    }
  });

  it('does not claim a label fix when the snippet has no form control', () => {
    const finding = makeFinding('label', '<div role="textbox"></div>');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.confidence).toBe('low');
    expect(patch.fixedCode).toContain('a11yfix [label]');
    expect(patch.fixedCode).toContain('<div role="textbox"></div>');
  });

  it('fixes frame-title by adding title attribute', () => {
    const finding = makeFinding(
      'frame-title',
      '<iframe src="https://maps.google.com"></iframe>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('title="Embedded content description"');
  });

  it('fixes target-blank with rel="noopener noreferrer"', () => {
    const finding = makeFinding(
      'target-blank',
      '<a href="https://example.com" target="_blank">External</a>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('rel="noopener noreferrer"');
  });

  it.each([
    ['rel="noopener"', 'rel="noopener noreferrer"'],
    ['rel="noreferrer noopener"', 'rel="noreferrer noopener"'],
    ['rel="NOOPENER"', 'rel="NOOPENER noreferrer"'],
    ['rel="nofollow"', 'rel="nofollow noopener noreferrer"'],
    ['rel=""', 'rel="noopener noreferrer"'],
    ["rel='author'", "rel='author noopener noreferrer'"],
  ])('target-blank merges an existing %s', (existing, expected) => {
    const finding = makeFinding(
      'target-blank',
      `<a href="https://example.com" target="_blank" ${existing}>External</a>`,
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain(expected);
    expect(patch.fixedCode.match(/\brel=/g)).toHaveLength(1);
  });

  it('target-blank ignores data-rel and data-target attributes', () => {
    const finding = makeFinding(
      'target-blank',
      '<a href="https://example.com" data-rel="x" data-target="_blank">External</a>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe(finding.nodes[0]!.html);
  });

  it('aria-hidden-focus removes only the real aria-hidden attribute', () => {
    const lookAlike = makeFinding(
      'aria-hidden-focus',
      '<a data-aria-hidden="true" href="/">x</a>',
    );
    const kept = generateHeuristicFix(lookAlike, lookAlike.nodes[0]!);
    expect(kept.fixedCode).toBe(
      '<a tabindex="-1" data-aria-hidden="true" href="/">x</a>',
    );

    const both = makeFinding(
      'aria-hidden-focus',
      '<a data-aria-hidden="true" aria-hidden="true" href="/">x</a>',
    );
    const removed = generateHeuristicFix(both, both.nodes[0]!);
    expect(removed.fixedCode).toBe('<a data-aria-hidden="true" href="/">x</a>');
  });

  it('aria-hidden-focus adds tabIndex={-1} for React when nothing can be removed', () => {
    const finding = makeFinding(
      'aria-hidden-focus',
      '<button>Focusable</button>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!, 'react');
    expect(patch.fixedCode).toBe('<button tabIndex={-1}>Focusable</button>');
  });

  it('aria-hidden-focus adds tabindex="-1" for plain HTML when nothing can be removed', () => {
    const finding = makeFinding(
      'aria-hidden-focus',
      '<button>Focusable</button>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toBe('<button tabindex="-1">Focusable</button>');
  });

  it('fixes aria-hidden-focus by removing aria-hidden attribute', () => {
    const finding = makeFinding(
      'aria-hidden-focus',
      '<button aria-hidden="true">Hidden Focus</button>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).not.toContain('aria-hidden="true"');
  });

  it('fixes duplicate-id by appending -unique suffix', () => {
    const finding = makeFinding(
      'duplicate-id',
      '<div id="header">Header</div>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('id="header-unique"');
  });

  it('suffixes the real id rather than a look-alike data-id', () => {
    const finding = makeFinding(
      'duplicate-id',
      '<div data-id="x" id="header">Header</div>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('data-id="x"');
    expect(patch.fixedCode).toContain(' id="header-unique"');
  });

  it('associates a label with the real id rather than a data-id', () => {
    const finding = makeFinding(
      'label',
      '<input data-id="x" id="email" type="text">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('<label for="email">');
  });

  it('adds an aria-label when only a data-id look-alike is present', () => {
    const finding = makeFinding('label', '<input data-id="x" type="text">');
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain('aria-label="Input label"');
    expect(patch.fixedCode).not.toContain('<label');
  });

  it('leaves data-class and data-for untouched in React output', () => {
    const finding = makeFinding(
      'image-alt',
      '<img class="a" data-class="b" data-for="c" src="pic.jpg">',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!, 'react');
    expect(patch.fixedCode).toContain('className="a"');
    expect(patch.fixedCode).toContain('data-class="b"');
    expect(patch.fixedCode).toContain('data-for="c"');
  });

  it('falls back to helpful comment for unknown rules', () => {
    const finding = makeFinding(
      'custom-rule',
      '<div class="widget">Content</div>',
    );
    const patch = generateHeuristicFix(finding, finding.nodes[0]!);
    expect(patch.fixedCode).toContain(
      '<!-- a11yfix [custom-rule]: Fix this element -->',
    );
    expect(patch.confidence).toBe('low');

    const reactPatch = generateHeuristicFix(
      finding,
      finding.nodes[0]!,
      'react',
    );
    expect(reactPatch.fixedCode).toContain(
      '{/* a11yfix [custom-rule]: Fix this element */}',
    );
  });
});

describe('remediation-providers', () => {
  const originalFetch = globalThis.fetch;
  const finding: Finding = {
    ruleId: 'image-alt',
    severity: 'critical',
    wcag: {
      criteria: ['1.1.1'],
      level: 'A',
      version: '2.0',
      isBestPractice: false,
    },
    description: 'Images must have alternate text',
    help: 'Images must have alternate text',
    nodes: [
      { html: '<img src="cat.jpg">', target: ['img'], failureSummary: null },
    ],
    nodeCount: 1,
    remediation: { summary: 'Add alt', details: '', helpUrl: '' },
  };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete process.env['OPENAI_API_KEY'];
    delete process.env['ANTHROPIC_API_KEY'];
  });

  it('resolves default HeuristicRemediationProvider', async () => {
    const provider = getRemediationProvider();
    expect(provider.name).toBe('heuristic');
    const patch = await provider.generateFix(finding, finding.nodes[0]!, {});
    expect(patch.fixedCode).toContain('alt="Image description"');
  });

  it('OpenAiRemediationProvider calls API when key provided', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  fixedCode: '<img src="cat.jpg" alt="A cute cat resting">',
                  explanation: 'Added detailed alt text for image.',
                  changes: ['Added alt attribute'],
                  confidence: 'high',
                }),
              },
            },
          ],
        }),
    });
    globalThis.fetch = mockFetch as never;

    const provider = new OpenAiRemediationProvider();
    const patch = await provider.generateFix(finding, finding.nodes[0]!, {
      apiKey: 'sk-test',
    });

    expect(mockFetch).toHaveBeenCalled();
    expect(patch.fixedCode).toBe(
      '<img src="cat.jpg" alt="A cute cat resting">',
    );
    expect(patch.explanation).toBe('Added detailed alt text for image.');
  });

  it('OpenAiRemediationProvider gracefully falls back to heuristic on failure', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network offline'));
    globalThis.fetch = mockFetch as never;

    const provider = new OpenAiRemediationProvider();
    const patch = await provider.generateFix(finding, finding.nodes[0]!, {
      apiKey: 'sk-test',
    });

    expect(patch.fixedCode).toContain('alt="Image description"');
  });

  it('AnthropicRemediationProvider calls API when key provided', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          content: [
            {
              text: JSON.stringify({
                fixedCode: '<img src="cat.jpg" alt="Orange tabby cat">',
                explanation: 'Described the cat in alt attribute.',
                changes: ['Added alt'],
                confidence: 'high',
              }),
            },
          ],
        }),
    });
    globalThis.fetch = mockFetch as never;

    const provider = new AnthropicRemediationProvider();
    const patch = await provider.generateFix(finding, finding.nodes[0]!, {
      apiKey: 'anthropic-test-key',
    });

    expect(mockFetch).toHaveBeenCalled();
    expect(patch.fixedCode).toBe('<img src="cat.jpg" alt="Orange tabby cat">');
  });

  it('CustomRemediationProvider calls custom endpoint', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  fixedCode: '<img src="cat.jpg" alt="Custom model cat">',
                  explanation: 'Ollama generated fix.',
                  changes: ['Added alt'],
                }),
              },
            },
          ],
        }),
    });
    globalThis.fetch = mockFetch as never;

    const provider = new CustomRemediationProvider();
    const patch = await provider.generateFix(finding, finding.nodes[0]!, {
      endpoint: 'http://localhost:11434/v1/chat/completions',
    });

    expect(patch.fixedCode).toBe('<img src="cat.jpg" alt="Custom model cat">');
  });
});

describe('generateReportRemediationPlan', () => {
  it('generates a multi-rule remediation plan', async () => {
    const report: AccessibilityReport = {
      score: 80,
      grade: 'B',
      findings: [
        {
          ruleId: 'image-alt',
          severity: 'critical',
          wcag: {
            criteria: ['1.1.1'],
            level: 'A',
            version: '2.0',
            isBestPractice: false,
          },
          description: 'Images must have alternate text',
          help: 'Images must have alternate text',
          nodes: [
            {
              html: '<img src="logo.png">',
              target: ['header > img'],
              failureSummary: null,
            },
          ],
          nodeCount: 1,
          remediation: { summary: 'Add alt', details: '', helpUrl: '' },
        },
        {
          ruleId: 'button-name',
          severity: 'serious',
          wcag: {
            criteria: ['4.1.2'],
            level: 'A',
            version: '2.0',
            isBestPractice: false,
          },
          description: 'Buttons must have discernible text',
          help: 'Buttons must have discernible text',
          nodes: [
            {
              html: '<button><svg></svg></button>',
              target: ['button.close'],
              failureSummary: null,
            },
          ],
          nodeCount: 1,
          remediation: { summary: 'Add name', details: '', helpUrl: '' },
        },
      ],
      breakdown: {
        totalPenalty: 20,
        countsBySeverity: { critical: 1, serious: 1, moderate: 0, minor: 0 },
        scoredFindings: 2,
        bestPracticeFindings: 0,
      },
      ruleCounts: {
        violations: 2,
        passes: 15,
        incomplete: 0,
        inapplicable: 10,
      },
      meta: {
        requestedUrl: 'https://example.com',
        finalUrl: 'https://example.com/',
        title: 'Example',
        scannedAt: '2026-09-10T12:00:00.000Z',
      },
    };

    const plan = await generateReportRemediationPlan(report, {
      framework: 'react',
    });

    expect(plan.framework).toBe('react');
    expect(plan.provider).toBe('heuristic');
    expect(plan.totalViolations).toBe(2);
    expect(plan.remediatedCount).toBe(2);
    expect(plan.results).toHaveLength(2);
    expect(plan.results[0]!.patches[0]!.fixedCode).toContain(
      'alt="Company logo"',
    );
    expect(plan.results[1]!.patches[0]!.fixedCode).toContain(
      'aria-label="Action description"',
    );
  });
});

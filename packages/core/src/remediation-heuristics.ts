import { generateUnifiedDiff } from './remediation-diff.js';
import type {
  Finding,
  FindingNode,
  RemediationConfidence,
  RemediationFramework,
  RemediationPatch,
} from './types.js';

interface FixDraft {
  readonly fixedCode: string;
  readonly explanation: string;
  readonly changes: readonly string[];
  readonly confidence: RemediationConfidence;
}

/**
 * Normalizes JSX / framework-specific attributes for React, Vue, Svelte.
 */
function applyFrameworkFormatting(
  code: string,
  framework: RemediationFramework,
): string {
  if (framework === 'react') {
    let formatted = code.replace(/(?<=\s)class="/g, 'className="');
    formatted = formatted.replace(/(?<=\s)for="/g, 'htmlFor="');
    // Ensure void tags close with self-closing slash if not already closed
    formatted = formatted.replace(
      /<(img|input|hr|br)([^>]*?)(?<!\/)>/gi,
      '<$1$2 />',
    );
    return formatted;
  }
  return code;
}

function fixImageAlt(html: string, framework: RemediationFramework): FixDraft {
  const srcMatch = /src=["']([^"']+)["']/i.exec(html);
  const src = srcMatch ? srcMatch[1]!.toLowerCase() : '';

  let altValue = 'Image description';
  if (src.includes('logo')) {
    altValue = 'Company logo';
  } else if (
    src.includes('avatar') ||
    src.includes('profile') ||
    src.includes('user')
  ) {
    altValue = 'User profile picture';
  } else if (src.includes('icon')) {
    altValue = 'Icon';
  } else if (src.includes('banner') || src.includes('hero')) {
    altValue = 'Hero banner';
  }

  let fixedCode: string;
  if (/\salt=/i.test(html)) {
    fixedCode = html.replace(/(?<=\s)alt=["'][^"']*["']/i, `alt="${altValue}"`);
  } else if (/<img\b/i.test(html)) {
    fixedCode = html.replace(/<img\b/i, `<img alt="${altValue}"`);
  } else if (/<input\b[^>]*type=["']image["']/i.test(html)) {
    fixedCode = html.replace(/<input\b/i, `<input alt="Submit"`);
    altValue = 'Submit';
  } else {
    fixedCode = `${html.trimEnd()} alt="${altValue}">`;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Images must have an alt attribute describing their content or purpose, or alt="" if purely decorative.',
    changes: [`Added descriptive alt="${altValue}" attribute`],
    confidence: 'high',
  };
}

function fixButtonName(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode: string;
  if (/<button\b/i.test(html)) {
    if (/\saria-label=/i.test(html)) {
      fixedCode = html.replace(
        /(?<=\s)aria-label=["'][^"']*["']/i,
        'aria-label="Action description"',
      );
    } else {
      fixedCode = html.replace(
        /<button\b/i,
        '<button aria-label="Action description"',
      );
    }
  } else {
    fixedCode = `<button aria-label="Action description">${html}</button>`;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Interactive buttons require an accessible name discernible to screen readers via visible text or aria-label.',
    changes: ['Added aria-label="Action description" for assistive technology'],
    confidence: 'high',
  };
}

function fixLinkName(html: string, framework: RemediationFramework): FixDraft {
  let fixedCode: string;
  if (/<a\b/i.test(html)) {
    if (/\saria-label=/i.test(html)) {
      fixedCode = html.replace(
        /(?<=\s)aria-label=["'][^"']*["']/i,
        'aria-label="Destination description"',
      );
    } else {
      fixedCode = html.replace(
        /<a\b/i,
        '<a aria-label="Destination description"',
      );
    }
  } else {
    fixedCode = `<a aria-label="Destination description">${html}</a>`;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Hyperlinks must have clear accessible names to communicate their destination to assistive technologies.',
    changes: [
      'Added aria-label="Destination description" to accessible link element',
    ],
    confidence: 'high',
  };
}

function fixColorContrast(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode: string;
  const style = /(?<=\s)style=(["'])([^"']*)\1/i.exec(html);
  if (style) {
    const value = style[2]!;
    // Match the `color` property only: `background-color` and `border-color`
    // end in `color:` too, and the value may be rgb(), hsl() or a name.
    const declaration = /(^|;)(\s*)color\s*:\s*[^;]*/i.exec(value);
    const fixedValue = declaration
      ? `${value.slice(0, declaration.index)}${declaration[1]}${declaration[2]}color: #1a1a1a${value.slice(declaration.index + declaration[0].length)}`
      : `color: #1a1a1a; ${value}`;
    // Splice by position so `data-style` and `$&` sequences stay untouched.
    const valueStart = style.index + style[0].indexOf(style[1]!) + 1;
    fixedCode = `${html.slice(0, valueStart)}${fixedValue}${html.slice(valueStart + value.length)}`;
  } else {
    fixedCode = html.replace(
      /<([a-zA-Z0-9]+)\b/i,
      '<$1 style="color: #1a1a1a;"',
    );
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Text content must maintain a minimum contrast ratio of 4.5:1 against its background (WCAG AA).',
    changes: ['Adjusted foreground text color to #1a1a1a for 4.5:1+ contrast'],
    confidence: 'medium',
  };
}

function fixHtmlHasLang(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode: string;
  if (/<html\b/i.test(html)) {
    if (/\slang=/i.test(html)) {
      fixedCode = html.replace(/(?<=\s)lang=["'][^"']*["']/i, 'lang="en"');
    } else {
      fixedCode = html.replace(/<html\b/i, '<html lang="en"');
    }
  } else {
    fixedCode = '<html lang="en">\n' + html;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'The <html> root element must possess a valid lang attribute so screen readers pronounce text correctly.',
    changes: ['Added lang="en" attribute to the <html> document element'],
    confidence: 'high',
  };
}

const LANGUAGE_NAMES: Readonly<Record<string, string>> = {
  english: 'en',
  turkish: 'tr',
  türkçe: 'tr',
  german: 'de',
  deutsch: 'de',
  french: 'fr',
  français: 'fr',
  francais: 'fr',
  spanish: 'es',
  español: 'es',
  espanol: 'es',
  italian: 'it',
  italiano: 'it',
  portuguese: 'pt',
  português: 'pt',
  dutch: 'nl',
  nederlands: 'nl',
  russian: 'ru',
  chinese: 'zh',
  japanese: 'ja',
  korean: 'ko',
  arabic: 'ar',
};

/** Returns a corrected BCP 47 tag, or undefined when the value cannot be fixed safely. */
function normalizeLanguageTag(value: string): string | undefined {
  const trimmed = value.trim();
  const key = trimmed.toLowerCase();
  if (Object.hasOwn(LANGUAGE_NAMES, key)) {
    return LANGUAGE_NAMES[key];
  }
  // language, optional script (4 letters), optional region (2 letters or 3 digits)
  const parts =
    /^([A-Za-z]{2,3})(?:[-_]([A-Za-z]{4}))?(?:[-_]([A-Za-z]{2}|\d{3}))?$/.exec(
      trimmed,
    );
  if (!parts) {
    return undefined;
  }
  const [, language, script, region] = parts;
  return [
    language!.toLowerCase(),
    script && script[0]!.toUpperCase() + script.slice(1).toLowerCase(),
    region?.toUpperCase(),
  ]
    .filter(Boolean)
    .join('-');
}

interface LangAttribute {
  index: number;
  length: number;
  quote: string;
  value: string;
}

/** Finds the opening tag's real `lang` attribute, whatever its quoting. */
function findLangAttribute(html: string): LangAttribute | undefined {
  const tag = /<[A-Za-z][^\s/>]*/.exec(html);
  if (!tag) {
    return undefined;
  }
  const attribute =
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
  let position = tag.index + tag[0].length;
  while (position < html.length) {
    const skipped = /[\s/]*/y;
    skipped.lastIndex = position;
    position += skipped.exec(html)![0].length;
    if (html[position] === '>') {
      return undefined;
    }
    attribute.lastIndex = position;
    const match = attribute.exec(html);
    if (!match) {
      return undefined;
    }
    if (match[1]!.toLowerCase() === 'lang') {
      const quote =
        match[2] !== undefined ? '"' : match[3] !== undefined ? "'" : '';
      const value = match[2] ?? match[3] ?? match[4];
      return value === undefined
        ? undefined
        : { index: match.index, length: match[0].length, quote, value };
    }
    position = match.index + match[0].length;
  }
  return undefined;
}

function fixInvalidLang(
  html: string,
  framework: RemediationFramework,
): FixDraft | undefined {
  const attribute = findLangAttribute(html);
  if (!attribute) {
    return undefined;
  }
  const corrected = normalizeLanguageTag(attribute.value);
  if (corrected === undefined || corrected === attribute.value) {
    return undefined;
  }

  const { quote } = attribute;
  const fixedCode = `${html.slice(0, attribute.index)}lang=${quote}${corrected}${quote}${html.slice(attribute.index + attribute.length)}`;

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'The lang attribute must hold a valid BCP 47 language tag, such as "en" or "tr-TR", so screen readers pick the right pronunciation rules.',
    changes: [`Changed lang="${attribute.value}" to lang="${corrected}"`],
    confidence: 'medium',
  };
}

function fixDocumentTitle(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode: string;
  // The title may carry attributes and span several lines.
  const existingTitle = /<title\b[^>]*>[\s\S]*?<\/title>/i;
  if (existingTitle.test(html)) {
    fixedCode = html.replace(
      existingTitle,
      '<title>Descriptive Page Title</title>',
    );
  } else if (/<head\b[^>]*>/i.test(html)) {
    // Keep the original opening tag so `<head class="...">` stays intact.
    fixedCode = html.replace(
      /<head\b[^>]*>/i,
      (head) => `${head}\n  <title>Descriptive Page Title</title>`,
    );
  } else {
    fixedCode = '<title>Descriptive Page Title</title>\n' + html;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Documents must contain a descriptive <title> in <head> to identify the page topic or purpose.',
    changes: ['Added <title>Descriptive Page Title</title> tag'],
    confidence: 'high',
  };
}

/** A form control that a label or aria-label can be attached to. */
const FORM_CONTROL = /<(?:input|select|textarea)\b/i;

function fixLabel(html: string, framework: RemediationFramework): FixDraft {
  let fixedCode: string;
  const idMatch = /\sid=["']([^"']+)["']/i.exec(html);

  if (idMatch) {
    const id = idMatch[1]!;
    const forAttr = framework === 'react' ? 'htmlFor' : 'for';
    fixedCode = `<label ${forAttr}="${id}">Input Label</label>\n${html}`;
  } else if (/\saria-label=/i.test(html)) {
    fixedCode = html.replace(
      /(?<=\s)aria-label=["'][^"']*["']/i,
      'aria-label="Input label"',
    );
  } else {
    fixedCode = html.replace(
      /<(input|select|textarea)\b/i,
      '<$1 aria-label="Input label"',
    );
  }
  const tag = /<(input|select|textarea)\b/i.exec(html)?.[1]?.toLowerCase();

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Form inputs require associated programmatic labels for screen reader identification and keyboard focus.',
    changes: [
      idMatch
        ? `Added <label> explicitly associated with id="${idMatch[1]}"`
        : `Added aria-label="Input label" to ${tag ?? 'input'} element`,
    ],
    confidence: 'high',
  };
}

function fixFrameTitle(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode: string;
  if (/<iframe\b/i.test(html)) {
    if (/\stitle=/i.test(html)) {
      fixedCode = html.replace(
        /(?<=\s)title=["'][^"']*["']/i,
        'title="Embedded content description"',
      );
    } else {
      fixedCode = html.replace(
        /<iframe\b/i,
        '<iframe title="Embedded content description"',
      );
    }
  } else {
    fixedCode = html;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Inline frames (<iframe>) must have an accessible title attribute describing their embedded content.',
    changes: ['Added title="Embedded content description" attribute to iframe'],
    confidence: 'high',
  };
}

function fixTargetBlank(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode = html;
  // Require leading whitespace so `data-target` / `data-rel` are not matched.
  if (/\starget=["']_blank["']/i.test(html)) {
    const relAttribute = /(\srel=)(["'])([^"']*)\2/i;
    const existing = relAttribute.exec(html);
    if (existing) {
      const tokens = existing[3]!.split(/\s+/).filter(Boolean);
      const lower = tokens.map((token) => token.toLowerCase());
      for (const required of ['noopener', 'noreferrer']) {
        if (!lower.includes(required)) tokens.push(required);
      }
      fixedCode = html.replace(
        relAttribute,
        (_match, prefix: string, quote: string) =>
          `${prefix}${quote}${tokens.join(' ')}${quote}`,
      );
    } else {
      fixedCode = html.replace(
        /(\starget=["']_blank["'])/i,
        '$1 rel="noopener noreferrer"',
      );
    }
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Links opening in a new window/tab must declare rel="noopener noreferrer" for security and announce new window opening.',
    changes: ['Added rel="noopener noreferrer" attribute'],
    confidence: 'high',
  };
}

function fixAriaHiddenFocus(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  let fixedCode = html.replace(/\s+aria-hidden=(["'])true\1/gi, '');
  if (fixedCode === html) {
    const tabIndex = framework === 'react' ? 'tabIndex={-1}' : 'tabindex="-1"';
    fixedCode = html.replace(/<([a-zA-Z0-9]+)\b/i, `<$1 ${tabIndex}`);
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Focusable elements should not be hidden from screen readers using aria-hidden="true".',
    changes: [
      'Removed aria-hidden="true" or ensured element is removed from tab order',
    ],
    confidence: 'medium',
  };
}

function fixDuplicateId(
  html: string,
  framework: RemediationFramework,
): FixDraft {
  const fixedCode = html.replace(
    /(?<=\s)id=["']([^"']+)["']/i,
    'id="$1-unique"',
  );

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Element IDs must be unique on the page to prevent invalid DOM queries and broken label/aria associations.',
    changes: ['Appended unique suffix to duplicate element ID attribute'],
    confidence: 'medium',
  };
}

function fixMetaViewport(
  html: string,
  framework: RemediationFramework,
): FixDraft | undefined {
  const contentMatch = /(?<=\s)content=(["'])([^"']*)\1/i.exec(html);
  if (!contentMatch) {
    return undefined;
  }

  const quote = contentMatch[1]!;
  const directives = contentMatch[2]!
    .split(/[,;]/)
    .map((directive) => directive.trim())
    .filter((directive) => directive.length > 0);
  const kept = directives.filter(
    (directive) => !/^(?:user-scalable|maximum-scale)\s*=/i.test(directive),
  );
  const content =
    kept.length > 0 ? kept.join(', ') : 'width=device-width, initial-scale=1';
  // Splice by position: replacing the matched text would hit `data-content`
  // first and expand `$&` sequences in a redirect URL.
  const fixedCode = `${html.slice(0, contentMatch.index)}content=${quote}${content}${quote}${html.slice(contentMatch.index + contentMatch[0].length)}`;

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'The viewport meta tag must not disable pinch-zoom: users with low vision rely on zooming to read content.',
    changes: [
      'Removed user-scalable and maximum-scale from the viewport content',
    ],
    confidence: 'high',
  };
}

function fixTabindex(
  html: string,
  framework: RemediationFramework,
): FixDraft | undefined {
  const attribute =
    /(?<=\s)(tabindex|tabIndex)=(?:(["'])(\d+)\2|\{(\d+)\})/.exec(html);
  if (!attribute) {
    return undefined;
  }

  const name = framework === 'react' ? 'tabIndex' : attribute[1]!;
  const replacement =
    framework === 'react' || attribute[4] !== undefined
      ? `${name}={0}`
      : `${name}=${attribute[2]}0${attribute[2]}`;
  // Splice by position: replacing the matched text would hit `data-tabindex`
  // first when both carry the same value.
  const fixedCode = `${html.slice(0, attribute.index)}${replacement}${html.slice(attribute.index + attribute[0].length)}`;

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'A tabindex greater than 0 forces the element ahead of the natural focus order, which confuses keyboard and screen reader users. Use 0 so it follows the document order.',
    changes: ['Set the positive tabindex to 0'],
    confidence: 'medium',
  };
}

function fixScrollableRegion(
  html: string,
  framework: RemediationFramework,
): FixDraft | undefined {
  const opening = /^\s*<([A-Za-z][\w:-]*)([^>]*)>/.exec(html);
  if (!opening) {
    return undefined;
  }

  const tagEnd = opening[0].length - opening[2]!.length - 1;
  const attribute =
    /(?<=\s)(tabindex|tabIndex)=(?:(["'])(-?\d+)\2|\{(-?\d+)\})/.exec(
      opening[2]!,
    );
  const reactValue = framework === 'react';

  let fixedCode: string;
  let change: string;
  if (attribute) {
    const value = Number(attribute[3] ?? attribute[4]);
    if (value >= 0) {
      // Already focusable: another problem causes the finding.
      return undefined;
    }
    const name = reactValue ? 'tabIndex' : attribute[1]!;
    const replacement =
      reactValue || attribute[4] !== undefined
        ? `${name}={0}`
        : `${name}=${attribute[2]}0${attribute[2]}`;
    // Splice by position: replacing the matched text would hit `data-tabindex`
    // first when both carry the same value.
    const from = tagEnd + attribute.index;
    fixedCode = `${html.slice(0, from)}${replacement}${html.slice(from + attribute[0].length)}`;
    change = 'Set the negative tabindex to 0';
  } else {
    const attr = reactValue ? 'tabIndex={0}' : 'tabindex="0"';
    fixedCode = `${html.slice(0, tagEnd)} ${attr}${html.slice(tagEnd)}`;
    change = `Added ${attr} so keyboard users can focus and scroll the region`;
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'A scrollable region must be reachable by keyboard so users who cannot use a mouse can scroll its content. tabindex="0" adds it to the natural focus order; give it a role and an accessible name if it holds important content.',
    changes: [change],
    confidence: 'medium',
  };
}

function fixMetaRefresh(
  html: string,
  framework: RemediationFramework,
): FixDraft | undefined {
  const contentMatch =
    /(?<=\s)content=(["'])\s*(\d+(?:\.\d+)?)\s*([^"']*)\1/i.exec(html);
  if (!contentMatch) {
    return undefined;
  }

  const quote = contentMatch[1]!;
  const rest = contentMatch[3]!.replace(/^[;,]\s*/, '');
  const content = rest.length > 0 ? `0; ${rest}` : '0';
  // Splice by position: replacing the matched text would hit `data-content`
  // first and expand `$&` sequences in a redirect URL.
  const fixedCode = `${html.slice(0, contentMatch.index)}content=${quote}${content}${quote}${html.slice(contentMatch.index + contentMatch[0].length)}`;

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'A timed meta refresh moves or reloads the page before users have finished reading it. A delay of 0 redirects immediately; remove the tag entirely if no redirect is needed.',
    changes: ['Set the meta refresh delay to 0'],
    confidence: 'medium',
  };
}

function fixInputButtonName(
  html: string,
  framework: RemediationFramework,
): FixDraft | undefined {
  const opening = /^\s*<input\b([^>]*)>/i.exec(html);
  if (!opening) {
    return undefined;
  }

  const attributes = opening[1]!;
  const type = /(?<=\s)type=(["']?)([A-Za-z]+)\1/i.exec(attributes)?.[2];
  const label =
    type?.toLowerCase() === 'submit'
      ? 'Submit'
      : type?.toLowerCase() === 'reset'
        ? 'Reset'
        : 'Button';

  const emptyValue = /(?<=\s)value=(["'])\s*\1/i.exec(html);
  let fixedCode: string;
  if (emptyValue) {
    // Splice by position: `data-value` must not be touched.
    fixedCode = `${html.slice(0, emptyValue.index)}value=${emptyValue[1]}${label}${emptyValue[1]}${html.slice(emptyValue.index + emptyValue[0].length)}`;
  } else if (/(?<=\s)value=/i.test(html)) {
    // A non-empty value already names the button: another problem is reported.
    return undefined;
  } else {
    fixedCode = html.replace(/<input\b/i, `<input value="${label}"`);
  }

  return {
    fixedCode: applyFrameworkFormatting(fixedCode, framework),
    explanation:
      'Input buttons take their accessible name from the value attribute, so an empty or missing value leaves screen reader users with an unnamed button. Replace the placeholder with text that describes the action.',
    changes: [`Set value="${label}" so the input button has a name`],
    confidence: 'medium',
  };
}

function fixGenericFallback(
  finding: Finding,
  node: FindingNode,
  framework: RemediationFramework,
): FixDraft {
  const summary =
    node.failureSummary ?? finding.remediation.summary ?? finding.description;

  const comment =
    framework === 'react'
      ? `{/* a11yfix [${finding.ruleId}]: ${summary} */}\n${node.html}`
      : `<!-- a11yfix [${finding.ruleId}]: ${summary} -->\n${node.html}`;

  return {
    fixedCode: applyFrameworkFormatting(comment, framework),
    explanation: `${finding.help}. ${finding.description}`,
    changes: [`Guidance: ${summary}`],
    confidence: 'low',
  };
}

/**
 * Generates a deterministic code patch for an accessibility finding node.
 *
 * @param finding - The parent accessibility finding.
 * @param node - The specific failing DOM node.
 * @param framework - The target frontend framework syntax.
 * @returns Complete RemediationPatch with unified diff and explanation.
 */
export function generateHeuristicFix(
  finding: Finding,
  node: FindingNode,
  framework: RemediationFramework = 'html',
): RemediationPatch {
  const originalHtml = node.html;
  let draft: FixDraft;

  switch (finding.ruleId) {
    case 'image-alt':
    case 'input-image-alt':
      draft = fixImageAlt(originalHtml, framework);
      break;
    case 'button-name':
      draft = fixButtonName(originalHtml, framework);
      break;
    case 'link-name':
      draft = fixLinkName(originalHtml, framework);
      break;
    case 'color-contrast':
      draft = fixColorContrast(originalHtml, framework);
      break;
    case 'html-has-lang':
      draft = fixHtmlHasLang(originalHtml, framework);
      break;
    case 'html-lang-valid':
    case 'valid-lang':
      draft =
        fixInvalidLang(originalHtml, framework) ??
        fixGenericFallback(finding, node, framework);
      break;
    case 'document-title':
      draft = fixDocumentTitle(originalHtml, framework);
      break;
    case 'label':
    case 'select-name':
      draft = FORM_CONTROL.test(originalHtml)
        ? fixLabel(originalHtml, framework)
        : fixGenericFallback(finding, node, framework);
      break;
    case 'frame-title':
      draft = fixFrameTitle(originalHtml, framework);
      break;
    case 'target-blank':
      draft = fixTargetBlank(originalHtml, framework);
      break;
    case 'aria-hidden-focus':
      draft = fixAriaHiddenFocus(originalHtml, framework);
      break;
    case 'duplicate-id':
    case 'duplicate-id-active':
    case 'duplicate-id-aria':
      draft = fixDuplicateId(originalHtml, framework);
      break;
    case 'meta-viewport':
    case 'meta-viewport-large':
      draft =
        fixMetaViewport(originalHtml, framework) ??
        fixGenericFallback(finding, node, framework);
      break;
    case 'meta-refresh':
      draft =
        fixMetaRefresh(originalHtml, framework) ??
        fixGenericFallback(finding, node, framework);
      break;
    case 'scrollable-region-focusable':
      draft =
        fixScrollableRegion(originalHtml, framework) ??
        fixGenericFallback(finding, node, framework);
      break;
    case 'input-button-name':
      draft =
        fixInputButtonName(originalHtml, framework) ??
        fixGenericFallback(finding, node, framework);
      break;
    case 'tabindex':
      draft =
        fixTabindex(originalHtml, framework) ??
        fixGenericFallback(finding, node, framework);
      break;
    default:
      draft = fixGenericFallback(finding, node, framework);
      break;
  }

  const diff = generateUnifiedDiff(originalHtml, draft.fixedCode);

  return {
    ruleId: finding.ruleId,
    target: node.target,
    originalHtml,
    fixedCode: draft.fixedCode,
    explanation: draft.explanation,
    framework,
    confidence: draft.confidence,
    changes: draft.changes,
    diff,
  };
}

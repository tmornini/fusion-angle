import { micromark } from 'micromark';
import {
    gfmAutolinkLiteral,
    gfmAutolinkLiteralHtml,
} from 'micromark-extension-gfm-autolink-literal';
import {
    gfmStrikethrough,
    gfmStrikethroughHtml,
} from 'micromark-extension-gfm-strikethrough';
import { gfmTable, gfmTableHtml } from 'micromark-extension-gfm-table';
import { type SafeHtml, trusted } from './safe-html.ts';

// The one module that names the Markdown library, and the one
// place its string becomes SafeHtml. A message is written by
// any member, so four choices hold, each the library's own
// default or a construct this adapter turns off:
//
// - Raw HTML shows as text: allowDangerousHtml is never set,
//   so the library escapes every tag and comment.
// - A link keeps only a safe target (http, https, irc, ircs,
//   mailto, xmpp, or relative): allowDangerousProtocol is
//   never set, so javascript: and data: render href="".
// - An image shows as its link: labelStartImage is off, so
//   a remote image, a tracker, is never fetched.
// - A character reference shows as typed: characterReference
//   is off, since a decoded &#x202E; or &rlm; would put back
//   the characters the text rule refuses.
export function markdownHtmlOf(text: string): SafeHtml {
    return trusted(micromark(text, {
        extensions: [
            gfmTable(),
            gfmStrikethrough(),
            gfmAutolinkLiteral(),
            {
                disable: {
                    null: ['labelStartImage', 'characterReference'],
                },
            },
        ],
        htmlExtensions: [
            gfmTableHtml(),
            gfmStrikethroughHtml(),
            gfmAutolinkLiteralHtml(),
        ],
    }));
}

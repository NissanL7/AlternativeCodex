// Lightweight markdown renderer — headings, fences, lists, bold/italic/inline code,
// links, blockquotes, hr. No external deps; tuned for chat on a phone.

import React, { useMemo } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { mono, usePalette } from '../theme';

interface Props {
  text: string;
  fontSize?: number;
}

type Inline = { t: 'text' | 'bold' | 'em' | 'code' | 'link'; v: string; href?: string };

function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('**')) out.push({ t: 'bold', v: tok.slice(2, -2) });
    else if (tok.startsWith('`')) out.push({ t: 'code', v: tok.slice(1, -1) });
    else if (tok.startsWith('[')) {
      const mm = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (mm) out.push({ t: 'link', v: mm[1], href: mm[2] });
      else out.push({ t: 'text', v: tok });
    } else out.push({ t: 'em', v: tok.slice(1, -1) });
    last = m.index + tok.length;
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
  return out;
}

function InlineText({ s, style, colorFor }: { s: string; style?: any; colorFor?: (t: Inline['t']) => string }) {
  const p = usePalette();
  const parts = useMemo(() => parseInline(s), [s]);
  return (
    <Text style={style}>
      {parts.map((part, i) => {
        const base = style?.fontSize ?? 15;
        if (part.t === 'bold') return <Text key={i} style={{ fontWeight: '700' }}>{part.v}</Text>;
        if (part.t === 'em') return <Text key={i} style={{ fontStyle: 'italic' }}>{part.v}</Text>;
        if (part.t === 'code')
          return (
            <Text key={i} style={{ fontFamily: mono, fontSize: base - 1, backgroundColor: p.glassBorder + '55', color: p.purple }}>
              {part.v}
            </Text>
          );
        if (part.t === 'link')
          return (
            <Text
              key={i}
              style={{ color: p.accent, textDecorationLine: 'underline' }}
              onPress={() => part.href && Linking.openURL(part.href).catch(() => {})}
            >
              {part.v}
            </Text>
          );
        return <Text key={i}>{part.v}</Text>;
      })}
    </Text>
  );
}

export default function Markdown({ text, fontSize = 15 }: Props) {
  const p = usePalette();

  const blocks = useMemo(() => {
    const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
    const out: React.ReactNode[] = [];
    let i = 0;
    let key = 0;
    while (i < lines.length) {
      const line = lines[i];

      // fenced code
      const fence = line.match(/^```(\w*)\s*$/);
      if (fence) {
        const lang = fence[1];
        const body: string[] = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
        i++; // closing fence
        out.push(
          <View key={key++} style={[styles.codeBlock, { backgroundColor: p.code, borderColor: p.glassBorder }]}>
            {lang ? (
              <Text style={[styles.lang, { color: p.sub }]}>{lang}</Text>
            ) : null}
            <Text selectable style={[styles.code, { color: p.text, fontSize: fontSize - 1 }]}>
              {body.join('\n')}
            </Text>
          </View>,
        );
        continue;
      }

      // heading
      const h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        const level = h[1].length;
        out.push(
          <Text
            key={key++}
            style={[
              styles.h,
              {
                color: p.text,
                fontSize: fontSize + (level === 1 ? 6 : level === 2 ? 3 : 1),
                marginTop: level <= 2 ? 10 : 6,
              },
            ]}
          >
            <InlineText s={h[2]} />
          </Text>,
        );
        i++;
        continue;
      }

      // hr
      if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push(<View key={key++} style={[styles.hr, { backgroundColor: p.glassBorder }]} />);
        i++;
        continue;
      }

      // blockquote
      if (line.startsWith('> ')) {
        const body: string[] = [];
        while (i < lines.length && lines[i].startsWith('> ')) body.push(lines[i++].slice(2));
        out.push(
          <View key={key++} style={[styles.quote, { borderLeftColor: p.accent }]}>
            <Text style={{ color: p.text, fontSize }}>
              <InlineText s={body.join(' ')} />
            </Text>
          </View>,
        );
        continue;
      }

      // unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*+]\s+/, ''));
        out.push(
          <View key={key++} style={{ marginTop: 4 }}>
            {items.map((it, j) => (
              <View key={j} style={styles.li}>
                <Text style={{ color: p.accent, fontSize, width: 16 }}>•</Text>
                <Text style={{ color: p.text, fontSize, flex: 1 }}>
                  <InlineText s={it} />
                </Text>
              </View>
            ))}
          </View>,
        );
        continue;
      }

      // ordered list
      if (/^\s*\d+[.)]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i]))
          items.push(lines[i++].replace(/^\s*(\d+)[.)]\s+/, '$1. '));
        out.push(
          <View key={key++} style={{ marginTop: 4 }}>
            {items.map((it, j) => (
              <View key={j} style={styles.li}>
                <Text style={{ color: p.text, fontSize, flex: 1 }}>
                  <InlineText s={it} />
                </Text>
              </View>
            ))}
          </View>,
        );
        continue;
      }

      // blank
      if (!line.trim()) {
        out.push(<View key={key++} style={{ height: 8 }} />);
        i++;
        continue;
      }

      // paragraph (merge consecutive plain lines)
      const para: string[] = [line];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|```|>\s|\s*[-*+]\s|\s*\d+[.)]\s)/.test(lines[i])
      ) {
        para.push(lines[i++]);
      }
      out.push(
        <Text key={key++} style={{ color: p.text, fontSize, lineHeight: fontSize + 6, marginTop: 4 }}>
          <InlineText s={para.join(' ')} />
        </Text>,
      );
    }
    return out;
  }, [text, fontSize, p]);

  return <View>{blocks}</View>;
}

const styles = StyleSheet.create({
  h: { fontWeight: '700', marginTop: 8, marginBottom: 2 },
  codeBlock: { borderRadius: 8, borderWidth: 1, marginVertical: 6, overflow: 'hidden' },
  lang: { fontSize: 10, paddingHorizontal: 10, paddingTop: 6, letterSpacing: 1, textTransform: 'uppercase' },
  code: { paddingHorizontal: 10, paddingVertical: 8, lineHeight: 19 },
  hr: { height: 1, marginVertical: 10 },
  quote: { borderLeftWidth: 3, paddingLeft: 10, marginVertical: 4 },
  li: { flexDirection: 'row', paddingLeft: 4, marginBottom: 3, gap: 4 },
});

import { Fragment, type ReactNode } from "react";

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(
        <code key={key} className="rounded bg-white/8 px-1 py-0.5 text-[0.85em] text-brand-200">
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (line.trim().startsWith("```")) {
      const buffer: string[] = [];
      index++;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        buffer.push(lines[index]);
        index++;
      }
      index++;
      blocks.push(
        <pre key={`code-${key++}`}>
          <code>{buffer.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const content = inline(heading[2], `h-${key}`);
      if (level === 1) blocks.push(<h1 key={`h-${key++}`}>{content}</h1>);
      else if (level === 2) blocks.push(<h2 key={`h-${key++}`}>{content}</h2>);
      else blocks.push(<h3 key={`h-${key++}`}>{content}</h3>);
      index++;
      continue;
    }

    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\.\s+/.test(line);
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[index])) {
        const item = lines[index].replace(/^\s*([-*]|\d+\.)\s+/, "");
        items.push(<li key={`li-${key}-${items.length}`}>{inline(item, `li-${key}-${items.length}`)}</li>);
        index++;
      }
      blocks.push(ordered ? <ol key={`ol-${key++}`}>{items}</ol> : <ul key={`ul-${key++}`}>{items}</ul>);
      continue;
    }

    if (line.trim().startsWith(">")) {
      const buffer: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith(">")) {
        buffer.push(lines[index].replace(/^\s*>\s?/, ""));
        index++;
      }
      blocks.push(<blockquote key={`q-${key++}`}>{inline(buffer.join(" "), `q-${key}`)}</blockquote>);
      continue;
    }

    if (!line.trim()) {
      index++;
      continue;
    }

    const buffer: string[] = [];
    while (index < lines.length && lines[index].trim() && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s|>)/.test(lines[index])) {
      buffer.push(lines[index]);
      index++;
    }
    blocks.push(
      <p key={`p-${key++}`}>
        {buffer.map((part, partIndex) => (
          <Fragment key={partIndex}>
            {inline(part, `p-${key}-${partIndex}`)}
            {partIndex < buffer.length - 1 ? <br /> : null}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="tf-prose text-sm text-zinc-300">{blocks}</div>;
}
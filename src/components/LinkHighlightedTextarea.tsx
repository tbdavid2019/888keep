import React, { useRef, useLayoutEffect } from 'react';
import { queueAutosize } from '@/lib/autosize';
import { findDetectedUrlsInText } from '@/lib/url-detect';
import { useUrlDetectionEnabled } from '@/lib/url-detection-setting';

function renderTextWithLinks(text: string) {
    if (!text) return null;
    const matches = findDetectedUrlsInText(text);
    if (matches.length === 0) return text;

    const elements: React.ReactNode[] = [];
    let lastIndex = 0;

    for (const match of matches) {
        if (match.start > lastIndex) {
            elements.push(
                <span key={`text-${lastIndex}`}>{text.substring(lastIndex, match.start)}</span>
            );
        }

        elements.push(
            <a
                key={`link-${match.start}`}
                href={match.href}
                target="_blank"
                rel="noopener noreferrer"
                className="underline decoration-info/60 text-info hover:text-info/80 pointer-events-auto cursor-pointer"
            >
                {match.rawUrl}
            </a>
        );

        lastIndex = match.end;
    }

    if (lastIndex < text.length) {
        elements.push(
            <span key={`text-${lastIndex}`}>{text.substring(lastIndex)}</span>
        );
    }

    return elements;
}

interface LinkHighlightedTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
    value: string;
}

export const LinkHighlightedTextarea = React.forwardRef<HTMLTextAreaElement, LinkHighlightedTextareaProps>(
    ({ value, className, onChange, placeholder, ...props }, ref) => {
        const localRef = useRef<HTMLTextAreaElement>(null);
        const textareaRef = (ref as React.MutableRefObject<HTMLTextAreaElement>) || localRef;
        const [detectUrls] = useUrlDetectionEnabled();

        useLayoutEffect(() => {
            queueAutosize(textareaRef.current);
        }, [textareaRef, value]);

        // Both layers receive the full className so variant-prefixed utilities
        // (e.g. dark:text-white) stay intact. The real textarea's glyphs are made
        // transparent via inline style, which reliably beats any text-* utility
        // regardless of Tailwind's stylesheet ordering. The wrapper stays
        // auto-sized so it never stretches to fill definite-height ancestors.
        // Both layers also share auto-dir, so a right-to-left line is laid out
        // the same in each and the caret stays under the text it edits.
        return (
            <div className="relative w-full flex">
                <div
                    className={`${className ?? ''} auto-dir absolute inset-0 pointer-events-none whitespace-pre-wrap break-words z-20`}
                    aria-hidden="true"
                >
                    {!value && placeholder ? (
                        <span className="text-muted-foreground">{placeholder}</span>
                    ) : detectUrls ? (
                        renderTextWithLinks(value)
                    ) : (
                        value
                    )}
                    {/* Add a zero-width space at the end to ensure empty lines render properly */}
                    &#8203;
                </div>
                <textarea
                    ref={textareaRef}
                    value={value}
                    onChange={(e) => {
                        if (onChange) onChange(e);
                        queueAutosize(e.target);
                    }}
                    placeholder=""
                    className={`${className ?? ''} auto-dir caret-foreground relative z-10 w-full`}
                    {...props}
                    style={{
                        color: 'transparent',
                        WebkitTextFillColor: 'transparent',
                        ...props.style,
                    }}
                />
            </div>
        );
    }
);

LinkHighlightedTextarea.displayName = 'LinkHighlightedTextarea';

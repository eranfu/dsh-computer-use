/**
 * Per-session computer-use toggle pill rendered in the conversation composer's
 * left tool row (`conversation.input.left`). Clicking turns computer-use tools
 * and system-prompt guidance on or off for the current session without restart.
 */
import * as React from 'react';
export interface ComposerPillProps {
    sessionId?: string;
}
export declare function createComposerPill(subscribeSettings?: (listener: () => void) => (() => void) | undefined): (props: ComposerPillProps) => React.DetailedReactHTMLElement<{
    type: string;
    className: string;
    'data-active': string;
    'aria-pressed': boolean;
    'aria-label': string;
    title: string;
    disabled: boolean;
    onClick: () => void;
}, HTMLElement> | null;

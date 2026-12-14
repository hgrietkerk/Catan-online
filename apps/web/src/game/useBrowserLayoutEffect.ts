import { useEffect, useLayoutEffect } from 'react';

/** Vóór het tekenen in de browser; buiten de browser (tests) gewoon na het tekenen, zonder waarschuwing. */
export const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

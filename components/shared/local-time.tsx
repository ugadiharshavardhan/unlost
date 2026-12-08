"use client";

import * as React from "react";
import { formatDateTimeUtc, formatShortDate } from "@/utils/format-date";

const subscribeNoop = () => () => {};

function useIsHydrated(): boolean {
  return React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );
}

const LOCAL_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

const LOCAL_SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function LocalDateTime({ value }: { value: string }) {
  const hydrated = useIsHydrated();
  if (!hydrated) {
    return <time dateTime={value}>{formatDateTimeUtc(value)}</time>;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return <time dateTime={value}>{value}</time>;
  }
  return <time dateTime={value}>{LOCAL_DATE_TIME_FORMATTER.format(date)}</time>;
}

export function LocalShortDate({ value }: { value: string }) {
  const hydrated = useIsHydrated();
  if (!hydrated) {
    return <time dateTime={value}>{formatShortDate(value)}</time>;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return <time dateTime={value}>{value}</time>;
  }
  return <time dateTime={value}>{LOCAL_SHORT_DATE_FORMATTER.format(date)}</time>;
}

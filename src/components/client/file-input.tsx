"use client";

import type { InputHTMLAttributes } from "react";

/**
 * A file field that refuses files over the upload limit before they're sent, so a large file gets a
 * clear message instead of the server rejecting the whole request.
 */
export function FileInput({ maxBytes = 4 * 1024 * 1024, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { maxBytes?: number }) {
  return (
    <input
      {...props}
      type="file"
      onChange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.setCustomValidity(f && f.size > maxBytes ? `This file is ${(f.size / 1024 / 1024).toFixed(1)} MB. Files up to ${Math.round(maxBytes / 1024 / 1024)} MB are supported.` : "");
        e.currentTarget.reportValidity();
        props.onChange?.(e);
      }}
    />
  );
}

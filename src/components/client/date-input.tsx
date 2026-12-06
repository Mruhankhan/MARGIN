"use client";

import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";

/**
 * A native date field that marks itself empty, so the browser's "mm/dd/yyyy"
 * can be shown in the placeholder colour. CSS alone can't tell an empty date
 * field from a filled one.
 */
export function DateInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const { defaultValue, value, onChange, ...rest } = props;
  const ref = useRef<HTMLInputElement>(null);
  const [empty, setEmpty] = useState(!(value ?? defaultValue));

  // A form reset puts the default back without firing change.
  useEffect(() => {
    const form = ref.current?.form;
    if (!form) return;
    const onReset = () => setTimeout(() => setEmpty(!ref.current?.value));
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  return (
    <input
      {...rest}
      ref={ref}
      type="date"
      value={value}
      defaultValue={defaultValue}
      data-empty={empty ? "true" : undefined}
      onChange={(e) => {
        setEmpty(!e.currentTarget.value);
        onChange?.(e);
      }}
    />
  );
}

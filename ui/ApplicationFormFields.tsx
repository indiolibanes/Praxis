import type { InputHTMLAttributes, ReactNode, Ref, TextareaHTMLAttributes } from 'react';

export function FormInput({ label, ref, ...props }: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  ref: Ref<HTMLInputElement>;
}) {
  return <label>{label}<input ref={ref} defaultValue={props.type === 'checkbox' ? '' : undefined} {...props} /></label>;
}

export function FormText({ label, ref, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  ref: Ref<HTMLTextAreaElement>;
}) {
  return <label>{label}<textarea rows={3} ref={ref} {...props} /></label>;
}

export function FormFeedback({ children }: { children?: ReactNode }) {
  return <p className="praxis-feedback" role="status">{children}</p>;
}

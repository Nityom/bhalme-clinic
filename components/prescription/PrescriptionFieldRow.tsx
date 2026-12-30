import type { ReactNode } from 'react';

interface PrescriptionFieldRowProps {
  title: string;
  htmlFor?: string;
  actions?: ReactNode;
  titlePrefix?: ReactNode;
  highlightContainerOnFocus?: boolean;
  children: ReactNode;
}

export function PrescriptionInputBox({
  actions,
  highlightOnFocus = true,
  children,
}: {
  actions: ReactNode;
  highlightOnFocus?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex min-w-0 items-start gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 transition ${
        highlightOnFocus ? 'focus-within:border-emerald-600 focus-within:ring-1 focus-within:ring-emerald-600' : ''
      }`}
    >
      <div className="my-1 flex max-w-[48%] shrink-0 flex-wrap items-center gap-1 border-r border-slate-200 pr-2 text-slate-500">
        {actions}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export default function PrescriptionFieldRow({
  title,
  htmlFor,
  actions,
  titlePrefix,
  highlightContainerOnFocus = true,
  children,
}: PrescriptionFieldRowProps) {
  return (
    <div className="grid min-w-0 grid-cols-1 items-start gap-2 py-2 md:grid-cols-[10.625rem_minmax(0,1fr)] md:gap-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 md:pt-1.5">
        {titlePrefix}
        {htmlFor ? <label htmlFor={htmlFor} className="text-sm font-semibold text-slate-900">{title}</label>
          : <div className="text-sm font-semibold text-slate-900">{title}</div>}
      </div>
      <div className="min-w-0">
        {actions ? (
          <PrescriptionInputBox actions={actions} highlightOnFocus={highlightContainerOnFocus}>
            {children}
          </PrescriptionInputBox>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

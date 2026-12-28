import React, { useState } from 'react';
import { DEVELOPER } from './brand';

export const TERMS_VERSION = '2026-12-22';

const SECTIONS: [string, string][] = [
  ['Who we are', `This point-of-sale software is provided by ${DEVELOPER.name} (${DEVELOPER.phone}). By registering a shop you agree to these terms for yourself and your business.`],
  ['Your account', 'Give correct details and keep your passwords private. You are responsible for what your staff and auditors do with the access you give them.'],
  ['Payment', 'The price is agreed with you before you pay. A free trial may be given. New sales may be stopped if payment is more than 7 days late, or if these terms are broken. You can still view your records.'],
  ['Your data', 'Your business records belong to you. We store them to run the service, using cloud providers that may be outside Zambia. We look at them only to support you, run the service or obey the law.'],
  ['Customer information', 'If you record customer names or phone numbers, you must have the right to do so and follow the Data Protection Act of Zambia.'],
  ['Deleting your shop', 'The owner can ask for the shop to be deleted. It closes at once and can be cancelled for 30 days. After that the records may be permanently removed. We may keep payment records.'],
  ['Tax', 'This software is not connected to ZRA Smart Invoice and its receipts are not Smart Invoices. You are responsible for your tax duties and for keeping the records the law requires.'],
  ['Backups and availability', 'We cannot promise the service will never stop or lose data. Sync your phones often and export your records regularly. A lost or wiped phone loses anything not yet synced.'],
  ['Our responsibility', 'As far as the law allows, we are not liable for lost profit or indirect loss, and our total liability is limited to what you paid us in the last 3 months.'],
  ['Changes and law', 'We will tell you before important changes to these terms. The laws of Zambia apply.'],
];

/** Required tick box on the registration forms, with the terms readable in place (also offline). */
export default function TermsAgree() {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-xs text-slate-300">
        <input type="checkbox" required className="mt-0.5 h-4 w-4 shrink-0" />
        <span>I agree to the Terms and Conditions.</span>
      </label>
      <button type="button" onClick={() => setOpen(!open)} className="text-xs font-bold text-amber-400 underline">{open ? 'Hide' : 'Read'} the Terms and Conditions</button>
      {open && (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 select-text">
          {SECTIONS.map(([title, text]) => <p key={title} className="text-[11px] text-slate-400"><b className="text-slate-200">{title}. </b>{text}</p>)}
          <p className="text-[11px] text-slate-500">Version {TERMS_VERSION}</p>
        </div>
      )}
    </div>
  );
}

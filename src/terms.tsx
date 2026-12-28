import React, { useState } from 'react';
import { DEVELOPER } from './brand';

export const TERMS_VERSION = '2026-12-28';

const OWNER = 'Moses Shawa, trading as MjTech (not yet a registered business)';
const CONTACT = `${DEVELOPER.phone} or ${DEVELOPER.site}`;

const DOCS: [string, [string, string][]][] = [
  ['Terms and Conditions', [
    ['Who we are', `This point-of-sale service is provided by ${OWNER} ("we"). Contact: ${CONTACT}.`],
    ['Agreement', 'By registering a shop you accept these Terms, the Privacy Policy and the Software Licence, for yourself and your business. You must be at least 18 and allowed to act for the business.'],
    ['Your account', 'Give correct details and keep your passwords private. You are responsible for what your staff and auditors do with the access you give them. Tell us quickly if you think someone else has access.'],
    ['Acceptable use', 'Do not use the service to break the law, sell goods you are not allowed to sell, reach another shop\u2019s data, or damage or overload the service.'],
    ['Payment', 'The price and period are agreed with you before you pay. A free trial may be given. Ask us about a refund if you paid by mistake or the service could not be used; refunds are decided fairly and as the law requires.'],
    ['Late payment and suspension', 'New sales may be stopped if payment is more than 7 days late, or if these terms are broken. You can still view your records.'],
    ['Deleting your shop', 'The owner can ask for the shop to be deleted. It closes and can be cancelled for 30 days. After that the records may be permanently removed. Export what you need first.'],
    ['Tax', 'This software is not connected to ZRA Smart Invoice and its receipts are not Smart Invoices. You are responsible for your tax duties and for keeping the records the law requires.'],
    ['Backups and availability', 'We cannot promise the service will never stop or lose data. Sync your devices often and export your records regularly. A lost or wiped device loses anything not yet synced.'],
    ['Our responsibility', 'As far as the law allows, we are not liable for lost profit or indirect loss, and our total liability is limited to what you paid us in the last 3 months. Nothing here removes rights that the law does not allow us to remove.'],
    ['Ending the service', 'You may stop at any time. We may end the service with 30 days\u2019 notice, or at once for serious misuse. You will be given a fair chance to export your records where the law allows.'],
    ['Changes, disputes and law', 'We will tell you before important changes. Please raise a dispute with us first. The laws of Zambia apply and the courts of Zambia decide disputes.'],
  ]],
  ['Privacy Policy', [
    ['What we collect', 'Names, email addresses and roles of owners, staff and auditors; business details; products and photos; sales, stock, expense and cash records; customer names and phone numbers you enter for credit or tabs; payments you make to us; and acceptance of these terms. We do not ask for bank card numbers.'],
    ['Why', 'To run your account and the point of sale, sync your devices, give support, manage payment, keep the service secure and obey the law. We do not sell your data or use it for advertising.'],
    ['Who is responsible', 'You are responsible for the information about your customers and staff that you put in the app; we handle it for you. We are responsible for your account and payment details. You must tell your staff and customers how their information is used.'],
    ['On your device', 'The app keeps records and sign-in details on the device so it works without internet. Lock your devices and remove people who leave.'],
    ['Who can see it', 'People you give access to. Our administrator sees shop names, owner contacts, number of users, date of last sale and payments, and may access records only for support, to run the service or where the law requires.'],
    ['Service providers', 'We use Supabase (database and sign-in) and Cloudflare (website). Data may be stored and processed outside Zambia, subject to the Data Protection Act No. 3 of 2021.'],
    ['How long', 'While your shop is active. After a deletion request and the 30 days, shop records may be removed. We keep payment and acceptance records as needed for legal and accounting reasons.'],
    ['Your rights', `You may ask to see, correct, delete or receive a copy of your personal information, or object to how it is used. Contact us on ${CONTACT}. You may also complain to the Office of the Data Protection Commissioner of Zambia.`],
    ['Security', 'We use sign-in controls and limit each shop to its own records. No system is completely secure. If a breach affects your data we will tell you and the Data Protection Commissioner as the law requires.'],
  ]],
  ['Software Licence', [
    ['Ownership', `The software, its design and the MjTech name and logo belong to ${OWNER}. Your business records remain yours.`],
    ['What you may do', 'While your subscription or trial is active, your business may use the software on its own devices with its own staff. The licence is not exclusive and cannot be transferred.'],
    ['What you may not do', 'You may not copy, resell, rent, share or modify the software, try to get its source code, or get around payment or security controls, except where the law allows.'],
    ['Third-party software', 'The app includes open-source components that remain under their own licences.'],
    ['No warranty', 'The software is provided as it is, as far as the law allows. Check your records and totals.'],
  ]],
];

/** All three documents, readable in place (also offline). */
export function LegalDocs() {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <button type="button" onClick={() => setOpen(!open)} className="text-xs font-bold text-amber-400 underline">{open ? 'Hide' : 'Read'} the Terms, Privacy Policy and Licence</button>
      {open && (
        <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2 select-text">
          {DOCS.map(([doc, sections]) => (
            <div key={doc} className="space-y-2">
              <h4 className="text-xs font-extrabold text-slate-100">{doc}</h4>
              {sections.map(([title, text]) => <p key={title} className="text-[11px] text-slate-400"><b className="text-slate-200">{title}. </b>{text}</p>)}
            </div>
          ))}
          <p className="text-[11px] text-slate-500">Version {TERMS_VERSION}</p>
        </div>
      )}
    </div>
  );
}

/** Required tick box on the registration forms. */
export default function TermsAgree() {
  return (
    <div className="space-y-2">
      <label className="flex items-start gap-2 text-xs text-slate-300">
        <input type="checkbox" required className="mt-0.5 h-4 w-4 shrink-0" />
        <span>I agree to the Terms and Conditions, Privacy Policy and Software Licence.</span>
      </label>
      <LegalDocs />
    </div>
  );
}

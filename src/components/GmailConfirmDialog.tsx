import React from 'react';
import { Mail, Send, X, ShieldCheck } from 'lucide-react';

interface GmailConfirmDialogProps {
  isOpen: boolean;
  senderEmail: string | null;
  recipients: string[];
  subject: string;
  bodyPreview: string;
  isSending?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const GmailConfirmDialog: React.FC<GmailConfirmDialogProps> = ({
  isOpen,
  senderEmail,
  recipients,
  subject,
  bodyPreview,
  isSending = false,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;

  const recipientSummary =
    recipients.length === 1
      ? recipients[0]
      : `${recipients.length} recipients (${recipients.slice(0, 3).join(', ')}${
          recipients.length > 3 ? ` +${recipients.length - 3} more` : ''
        })`;

  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-[#1557B0]">
              <Mail className="w-4.5 h-4.5" />
            </div>
            <div>
              <h4 className="text-sm sm:text-base font-extrabold text-[#082B63]">
                Confirm Sending Email via Gmail
              </h4>
              <p className="text-[11px] text-slate-500">
                Review the recipient and message details before sending.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSending}
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
            aria-label="Cancel confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5 text-xs bg-slate-50 border border-slate-200/80 rounded-xl p-3.5">
          <div>
            <span className="font-bold text-slate-500 uppercase text-[10px] block">From Gmail</span>
            <span className="font-mono font-semibold text-[#082B63]">
              {senderEmail || 'Connected Google Account'}
            </span>
          </div>
          <div>
            <span className="font-bold text-slate-500 uppercase text-[10px] block">
              To ({recipients.length})
            </span>
            <span className="font-mono font-semibold text-slate-900 break-all">
              {recipientSummary}
            </span>
          </div>
          <div>
            <span className="font-bold text-slate-500 uppercase text-[10px] block">Subject</span>
            <span className="font-semibold text-slate-900">{subject}</span>
          </div>
          <div>
            <span className="font-bold text-slate-500 uppercase text-[10px] block mb-1">
              Message Preview
            </span>
            <div className="max-h-32 overflow-y-auto bg-white border border-slate-200 rounded-lg p-2.5 text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">
              {bodyPreview}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 text-[11px] text-slate-600 bg-blue-50/70 border border-blue-200/70 rounded-xl p-2.5">
          <ShieldCheck className="w-4 h-4 text-[#1557B0] shrink-0 mt-0.5" />
          <span>
            This will immediately send {recipients.length === 1 ? 'this email' : `${recipients.length} emails`} from your authorized Gmail account.
          </span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={isSending}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSending}
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-[#1557B0] hover:bg-[#082B63] shadow-sm cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSending ? 'Sending...' : 'Confirm & Send via Gmail'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default GmailConfirmDialog;

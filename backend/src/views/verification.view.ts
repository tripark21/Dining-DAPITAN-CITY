export function formatIdentityDocument<T extends { identity_document_id: string }>(doc: T) {
  return {
    ...doc,
    download_url: `/api/v1/verifications/documents/${doc.identity_document_id}/file`,
  };
}

export function formatVerificationSubmission<T extends { identity_document_id: string }>(
  doc: T,
  verificationRecord: Record<string, unknown>
) {
  return {
    identity_document: formatIdentityDocument(doc),
    verification_record: verificationRecord,
  };
}

export function formatVerificationSummary<T extends { identity_document_id: string }>(
  docs: T[],
  verifications: Array<Record<string, unknown>>
) {
  const latest = verifications[0] ?? null;
  return {
    is_verified: latest?.status === 'APPROVED',
    latest_verification: latest,
    verification_history: verifications,
    identity_documents: docs.map((doc) => formatIdentityDocument(doc)),
  };
}

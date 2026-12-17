/** Shapes returned by the Genesis /oms API that Closer still reads. */

export type Me = {
  id: string;
  email: string;
  name: string;
  role: string;
  role_label: string;
  tenant_id: string;
  /** Missing on Genesis versions that serve a single business. */
  business?: { id: string; name: string };
  permissions: string[];
  /** 'crm' when signed in through the CRM account, with no Genesis password. */
  via?: 'crm' | 'password';
};

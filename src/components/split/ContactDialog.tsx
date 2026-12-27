import React, { useState } from 'react';
import { db } from '../../db';
import { useTranslation } from '../../i18n';
import type { SplitParty } from '../../types';
import { Button } from '../common/Button';
import { Input } from '../common/Input';
import { Modal } from '../common/Modal';
import { SelectField } from '../common/SelectField';

type SplitRelationship = SplitParty['relationship'];

export interface ContactDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (contactId: string) => void;
}

/** Creates a contact to split with. Keep it mounted: what was typed survives closing the dialog. */
export const ContactDialog: React.FC<ContactDialogProps> = ({ isOpen, onClose, onCreated }) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState<SplitRelationship>('household_partner');
  const [pix, setPix] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const contact: SplitParty = {
      id: crypto.randomUUID(),
      name: name.trim(),
      phoneOrPix: pix.trim() || undefined,
      relationship,
      isArchived: false,
      createdAt: new Date().toISOString(),
    };

    await db.split_parties.add(contact);
    onCreated(contact.id);
    setName('');
    setPix('');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('split.new_contact')}
      subtitle={t('split.contact_modal_subtitle')}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label={t('split.contact_name_label')}
          placeholder={t('split.contact_name_placeholder')}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <SelectField
          label={t('split.relationship_label')}
          value={relationship}
          onChange={(e) => setRelationship(e.target.value as SplitRelationship)}
        >
          <option value="household_partner">{t('split.rel.household_partner')}</option>
          <option value="roommate">{t('split.rel.roommate')}</option>
          <option value="friend">{t('split.rel.friend')}</option>
          <option value="family">{t('split.rel.family')}</option>
          <option value="other">{t('split.rel.other')}</option>
        </SelectField>

        <Input
          label={t('split.pix_label')}
          placeholder={t('split.pix_placeholder')}
          value={pix}
          onChange={(e) => setPix(e.target.value)}
        />

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary">
            {t('split.register_contact')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

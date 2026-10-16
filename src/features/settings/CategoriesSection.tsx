import { Archive, ArchiveRestore, Merge, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button, IconButton } from '../../components/ui/Button';
import { CategoryIcon } from '../../components/ui/CategoryIcon';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { describedBy, Field, Input, SegmentedControl, Select } from '../../components/ui/Field';
import { Badge, Panel } from '../../components/ui/Primitives';
import { useToast } from '../../components/ui/Toast';
import { categoryUsage, createCategory, deleteCategory, mergeCategory, setCategoryArchived, updateCategory } from '../../data/categories';
import { DataError, userMessage } from '../../data/errors';
import { CATEGORY_COLOR_CHOICES } from '../../domain/defaults';
import type { Category, CategoryKind } from '../../domain/types';
import { useData } from '../../hooks/useData';

export function CategoriesSection() {
  const data = useData();
  const toast = useToast();
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [merging, setMerging] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState<{ category: Category; usage: number } | null>(null);
  const list = data.categories.filter((c) => c.kind === kind);
  const counts = new Map<string, number>();
  for (const t of data.transactions) if (t.categoryId) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);

  return (
    <Panel
      id="categories"
      className="scroll-mt-20"
      title="Categories"
      description="Rename, recolor, archive or merge categories. Archiving hides a category from pickers but keeps it on past transactions, so your history stays intact."
      action={
        <Button size="sm" icon={<Plus className="size-3.5" aria-hidden="true" />} onClick={() => setEditing('new')}>
          Add category
        </Button>
      }
    >
      <SegmentedControl<CategoryKind>
        label="Category type"
        value={kind}
        onChange={setKind}
        size="sm"
        options={[
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
        ]}
      />
      <ul className="mt-3 divide-y divide-line">
        {list.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
            <CategoryIcon icon={c.icon} color={c.color} size="sm" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{c.name}</span>
              {c.archived && (
                <Badge className="ml-2" tone="neutral">
                  Archived
                </Badge>
              )}
              <span className="ml-2 text-[12px] text-ink-3">
                {counts.get(c.id) ?? 0} transaction{counts.get(c.id) === 1 ? '' : 's'}
              </span>
            </span>
            <span className="flex">
              <IconButton label={`Edit ${c.name}`} size="sm" onClick={() => setEditing(c)}>
                <Pencil className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton label={`Merge ${c.name} into another category`} size="sm" onClick={() => setMerging(c)}>
                <Merge className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton
                label={c.archived ? `Restore ${c.name}` : `Archive ${c.name}`}
                size="sm"
                onClick={async () => {
                  try {
                    await setCategoryArchived(c.id, !c.archived);
                    toast.success(c.archived ? `${c.name} restored` : `${c.name} archived`);
                  } catch (error) {
                    toast.error(userMessage(error));
                  }
                }}
              >
                {c.archived ? <ArchiveRestore className="size-4" aria-hidden="true" /> : <Archive className="size-4" aria-hidden="true" />}
              </IconButton>
              <IconButton
                label={`Delete ${c.name}`}
                size="sm"
                onClick={async () => {
                  const usage = await categoryUsage(c.id);
                  setDeleting({ category: c, usage: usage.transactions + usage.budgets + usage.recurring });
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            </span>
          </li>
        ))}
      </ul>
      {editing && <CategoryDialog category={editing === 'new' ? null : editing} kind={kind} onClose={() => setEditing(null)} />}
      {merging && <MergeDialog category={merging} onClose={() => setMerging(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.category.name}?`}
        confirmLabel={deleting && deleting.usage > 0 ? 'Archive instead' : 'Delete category'}
        tone={deleting && deleting.usage > 0 ? 'default' : 'danger'}
        message={
          deleting && deleting.usage > 0 ? (
            <p>
              This category is used by {deleting.usage} record{deleting.usage === 1 ? '' : 's'}. Deleting it would leave them without a category, so ClearSpend will archive it instead. To move its
              transactions elsewhere, use Merge.
            </p>
          ) : (
            <p>This category isn’t used anywhere and will be removed permanently.</p>
          )
        }
        onConfirm={async () => {
          if (!deleting) return;
          try {
            if (deleting.usage > 0) {
              await setCategoryArchived(deleting.category.id, true);
              toast.success(`${deleting.category.name} archived`);
            } else {
              await deleteCategory(deleting.category.id);
              toast.success(`${deleting.category.name} deleted`);
            }
            setDeleting(null);
          } catch (error) {
            toast.error(userMessage(error));
          }
        }}
      />
    </Panel>
  );
}

function CategoryDialog({ category, kind, onClose }: { category: Category | null; kind: CategoryKind; onClose: () => void }) {
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState(category?.name ?? '');
  const [color, setColor] = useState(category?.color ?? CATEGORY_COLOR_CHOICES[0]!);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      if (category) await updateCategory(category.id, { name, color });
      else await createCategory({ name, kind, color });
      toast.success(category ? 'Category updated' : `Category “${name.trim()}” created`);
      onClose();
    } catch (err) {
      setError(err instanceof DataError ? err.message : userMessage(err));
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={category ? `Edit ${category.name}` : `New ${kind} category`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form={id} loading={saving}>
            Save
          </Button>
        </>
      }
    >
      <form id={id} onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Name" htmlFor={`${id}-name`} error={error}>
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(undefined);
            }}
            maxLength={60}
            autoFocus
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy(`${id}-name`, error)}
          />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium">Color</legend>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_COLOR_CHOICES.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name={`${id}-color`} checked={color === c} onChange={() => setColor(c)} className="peer sr-only" aria-label={`Color ${c}`} />
                <span className="block size-7 rounded-full ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:ring-2 peer-focus-visible:ring-focus" style={{ backgroundColor: c }} />
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

function MergeDialog({ category, onClose }: { category: Category; onClose: () => void }) {
  const data = useData();
  const toast = useToast();
  const id = useId();
  const options = data.categories.filter((c) => c.kind === category.kind && c.id !== category.id && !c.archived);
  const [target, setTarget] = useState(options[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const targetName = options.find((o) => o.id === target)?.name;

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Merge ${category.name}`}
      description="Moves every transaction, budget and bill to another category, then removes this one. Budgets in the same month are combined."
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={!target}
            onClick={async () => {
              setSaving(true);
              try {
                const result = await mergeCategory(category.id, target);
                toast.success(`Merged into ${targetName} (${result.transactions} transactions moved)`);
                onClose();
              } catch (error) {
                toast.error(userMessage(error));
                setSaving(false);
              }
            }}
          >
            Merge
          </Button>
        </>
      }
    >
      <Field label="Merge into" htmlFor={`${id}-target`}>
        <Select id={`${id}-target`} value={target} onChange={(e) => setTarget(e.target.value)}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </Select>
      </Field>
    </Dialog>
  );
}

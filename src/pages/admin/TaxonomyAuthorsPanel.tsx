import React, { useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { ArrowDown, ArrowUp, Edit3, Plus, Trash2 } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { clampText, toSlug } from '../../lib/sanitize';
import type { Author, Category, TagItem } from '../../types/news';

interface TaxonomyAuthorsPanelProps {
  mode: 'categories' | 'tags' | 'authors';
  categories: Category[];
  tags: TagItem[];
  authors: Author[];
  onRefresh: () => Promise<void>;
}

export function TaxonomyAuthorsPanel({
  mode,
  categories,
  tags,
  authors,
  onRefresh,
}: TaxonomyAuthorsPanelProps) {
  const { isAdmin, refreshPortalData } = usePortal();

  // Category state
  const [catEditId, setCatEditId] = useState<string | null>(null);
  const [catNameBn, setCatNameBn] = useState('');
  const [catNameEn, setCatNameEn] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDescBn, setCatDescBn] = useState('');
  const [catDescEn, setCatDescEn] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [catImage, setCatImage] = useState('');
  const [catSeoTitle, setCatSeoTitle] = useState('');
  const [catSeoDesc, setCatSeoDesc] = useState('');
  const [catVisible, setCatVisible] = useState(true);
  const [catMainNav, setCatMainNav] = useState(true);

  // Tag state
  const [tagNameBn, setTagNameBn] = useState('');
  const [tagNameEn, setTagNameEn] = useState('');
  const [tagSlug, setTagSlug] = useState('');
  const [tagTrending, setTagTrending] = useState(false);

  // Author state
  const [authEditId, setAuthEditId] = useState<string | null>(null);
  const [authNameBn, setAuthNameBn] = useState('');
  const [authNameEn, setAuthNameEn] = useState('');
  const [authRoleTitle, setAuthRoleTitle] = useState('Staff Correspondent');
  const [authBioBn, setAuthBioBn] = useState('');
  const [authBioEn, setAuthBioEn] = useState('');
  const [authAvatar, setAuthAvatar] = useState('');

  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const resetCategoryForm = () => {
    setCatEditId(null);
    setCatNameBn('');
    setCatNameEn('');
    setCatSlug('');
    setCatDescBn('');
    setCatDescEn('');
    setCatParentId('');
    setCatImage('');
    setCatSeoTitle('');
    setCatSeoDesc('');
    setCatVisible(true);
    setCatMainNav(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !catNameEn.trim() || !catNameBn.trim()) return;
    setSaving(true);
    setStatusMsg(null);
    const id = catEditId || `cat_${Date.now().toString(36)}`;
    const existingCat = categories.find((c) => c.id === catEditId);
    try {
      await setDoc(doc(db, 'categories', id), {
        nameBn: clampText(catNameBn, 80),
        nameEn: clampText(catNameEn, 80),
        slug: toSlug(catSlug || catNameEn).slice(0, 80),
        descriptionBn: clampText(catDescBn, 500),
        descriptionEn: clampText(catDescEn, 500),
        parentId: clampText(catParentId, 128),
        imageUrl: clampText(catImage, 1000),
        seoTitle: clampText(catSeoTitle, 160),
        seoDescription: clampText(catSeoDesc, 320),
        isVisible: catVisible,
        inMainNav: catMainNav,
        order: existingCat?.order ?? categories.length + 1,
        createdAt: existingCat?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      resetCategoryForm();
      await Promise.all([onRefresh(), refreshPortalData()]);
      setStatusMsg('Category saved.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `categories/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleMoveCategory = async (cat: Category, dir: -1 | 1) => {
    if (!isAdmin) return;
    const sorted = [...categories].sort((a, b) => a.order - b.order);
    const idx = sorted.findIndex((c) => c.id === cat.id);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const neighbor = sorted[swapIdx];
    await Promise.all([
      updateDoc(doc(db, 'categories', cat.id), { order: neighbor.order, updatedAt: serverTimestamp() }),
      updateDoc(doc(db, 'categories', neighbor.id), { order: cat.order, updatedAt: serverTimestamp() }),
    ]);
    await Promise.all([onRefresh(), refreshPortalData()]);
  };

  const handleDeleteCategory = async (id: string) => {
    if (!isAdmin) return;
    await deleteDoc(doc(db, 'categories', id));
    await Promise.all([onRefresh(), refreshPortalData()]);
  };

  const handleSaveTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagNameEn.trim() || !tagNameBn.trim()) return;
    setSaving(true);
    const id = `tag_${Date.now().toString(36)}`;
    try {
      await setDoc(doc(db, 'tags', id), {
        nameBn: clampText(tagNameBn, 80),
        nameEn: clampText(tagNameEn, 80),
        slug: toSlug(tagSlug || tagNameEn).slice(0, 80),
        isTrending: tagTrending,
        createdAt: serverTimestamp(),
      });
      setTagNameBn('');
      setTagNameEn('');
      setTagSlug('');
      setTagTrending(false);
      await Promise.all([onRefresh(), refreshPortalData()]);
      setStatusMsg('Tag created.');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `tags/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAuthor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !authNameEn.trim() || !authNameBn.trim()) return;
    setSaving(true);
    const id = authEditId || `auth_${Date.now().toString(36)}`;
    const existingAuth = authors.find((a) => a.id === authEditId);
    try {
      await setDoc(doc(db, 'authors', id), {
        nameBn: clampText(authNameBn, 120),
        nameEn: clampText(authNameEn, 120),
        slug: toSlug(authNameEn).slice(0, 100),
        roleTitle: clampText(authRoleTitle, 120),
        bioBn: clampText(authBioBn, 600),
        bioEn: clampText(authBioEn, 600),
        avatarUrl: clampText(authAvatar, 1000),
        isActive: true,
        createdAt: existingAuth?.createdAt || serverTimestamp(),
      });
      setAuthEditId(null);
      setAuthNameBn('');
      setAuthNameEn('');
      setAuthBioBn('');
      setAuthBioEn('');
      setAuthAvatar('');
      await Promise.all([onRefresh(), refreshPortalData()]);
      setStatusMsg('Author profile saved.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `authors/${id}`);
    } finally {
      setSaving(false);
    }
  };

  if (mode === 'categories') {
    const sortedCats = [...categories].sort((a, b) => a.order - b.order);
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveCategory}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit"
        >
          <h2 className="text-sm font-bold text-[#0B1B36]">
            {catEditId ? 'Edit Category' : 'Add Category / Subcategory'}
          </h2>
          {statusMsg && <p className="text-xs text-emerald-700">{statusMsg}</p>}
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={catNameBn}
              onChange={(e) => setCatNameBn(e.target.value)}
              placeholder="নাম (বাংলা)"
              className="px-3 py-2 text-xs border border-slate-300 rounded"
            />
            <input
              type="text"
              required
              value={catNameEn}
              onChange={(e) => {
                setCatNameEn(e.target.value);
                if (!catEditId) setCatSlug(toSlug(e.target.value));
              }}
              placeholder="Name (English)"
              className="px-3 py-2 text-xs border border-slate-300 rounded"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              value={catSlug}
              onChange={(e) => setCatSlug(toSlug(e.target.value))}
              placeholder="url-slug"
              className="px-3 py-2 text-xs font-mono border border-slate-300 rounded"
            />
            <select
              value={catParentId}
              onChange={(e) => setCatParentId(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-300 rounded"
            >
              <option value="">Top-Level Category</option>
              {categories
                .filter((c) => c.id !== catEditId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    Subcategory of {c.nameEn}
                  </option>
                ))}
            </select>
          </div>
          <input
            type="text"
            value={catDescBn}
            onChange={(e) => setCatDescBn(e.target.value)}
            placeholder="বিবরণ (বাংলা)"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={catDescEn}
            onChange={(e) => setCatDescEn(e.target.value)}
            placeholder="Description (English)"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={catImage}
            onChange={(e) => setCatImage(e.target.value)}
            placeholder="Category header image URL"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={catSeoTitle}
            onChange={(e) => setCatSeoTitle(e.target.value)}
            placeholder="SEO Title"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={catSeoDesc}
            onChange={(e) => setCatSeoDesc(e.target.value)}
            placeholder="SEO Meta Description"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <div className="flex gap-4 text-xs">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={catVisible} onChange={(e) => setCatVisible(e.target.checked)} />
              <span>Visible</span>
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={catMainNav} onChange={(e) => setCatMainNav(e.target.checked)} />
              <span>Show in Main Nav</span>
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving || !isAdmin}
              className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded hover:bg-slate-800"
            >
              {catEditId ? 'Update Category' : 'Add Category'}
            </button>
            {catEditId && (
              <button
                type="button"
                onClick={resetCategoryForm}
                className="px-3 py-2 text-xs border border-slate-200 rounded"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-bold text-[#0B1B36] mb-3">
            Navigation & Editorial Categories ({sortedCats.length})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {sortedCats.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-[#0B1B36]">
                    {c.nameEn} · {c.nameBn}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    /{c.slug} {c.inMainNav ? '· Main Nav' : ''} {!c.isVisible ? '· Hidden' : ''}
                  </div>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => handleMoveCategory(c, -1)} className="p-1 hover:bg-slate-100 rounded">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => handleMoveCategory(c, 1)} className="p-1 hover:bg-slate-100 rounded">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCatEditId(c.id);
                        setCatNameBn(c.nameBn);
                        setCatNameEn(c.nameEn);
                        setCatSlug(c.slug);
                        setCatDescBn(c.descriptionBn || '');
                        setCatDescEn(c.descriptionEn || '');
                        setCatParentId(c.parentId || '');
                        setCatImage(c.imageUrl || '');
                        setCatSeoTitle(c.seoTitle || '');
                        setCatSeoDesc(c.seoDescription || '');
                        setCatVisible(c.isVisible);
                        setCatMainNav(c.inMainNav);
                      }}
                      className="p-1 hover:bg-slate-100 rounded"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => handleDeleteCategory(c.id)} className="p-1 text-red-600 hover:bg-red-50 rounded">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'tags') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleSaveTag} className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit">
          <h2 className="text-sm font-bold text-[#0B1B36]">Add Topic Tag</h2>
          <input
            type="text"
            required
            value={tagNameBn}
            onChange={(e) => setTagNameBn(e.target.value)}
            placeholder="ট্যাগের নাম (বাংলা)"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            required
            value={tagNameEn}
            onChange={(e) => {
              setTagNameEn(e.target.value);
              setTagSlug(toSlug(e.target.value));
            }}
            placeholder="Tag Name (English)"
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
          />
          <input
            type="text"
            value={tagSlug}
            onChange={(e) => setTagSlug(toSlug(e.target.value))}
            placeholder="slug"
            className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded"
          />
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={tagTrending} onChange={(e) => setTagTrending(e.target.checked)} />
            <span>Mark as Trending Topic</span>
          </label>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Tag</span>
          </button>
        </form>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-bold text-[#0B1B36] mb-3">All Topic Tags ({tags.length})</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {tags.map((tg) => (
              <div key={tg.id} className="py-2.5 flex items-center justify-between">
                <div>
                  <span className="font-semibold text-[#0B1B36]">#{tg.nameEn}</span>{' '}
                  <span className="text-slate-500">({tg.nameBn})</span>
                  {tg.isTrending && <span className="ml-2 text-[#B91C1C] font-semibold">· Trending</span>}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'tags', tg.id));
                      await Promise.all([onRefresh(), refreshPortalData()]);
                    }}
                    className="p-1 text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Authors mode
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <form onSubmit={handleSaveAuthor} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3 h-fit">
        <h2 className="text-sm font-bold text-[#0B1B36]">
          {authEditId ? 'Edit Author Profile' : 'Add Author / Correspondent'}
        </h2>
        <input
          type="text"
          required
          value={authNameBn}
          onChange={(e) => setAuthNameBn(e.target.value)}
          placeholder="লেখকের নাম (বাংলা)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <input
          type="text"
          required
          value={authNameEn}
          onChange={(e) => setAuthNameEn(e.target.value)}
          placeholder="Author Name (English)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <input
          type="text"
          required
          value={authRoleTitle}
          onChange={(e) => setAuthRoleTitle(e.target.value)}
          placeholder="Title (e.g. Senior Diplomatic Correspondent)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <textarea
          rows={2}
          value={authBioBn}
          onChange={(e) => setAuthBioBn(e.target.value)}
          placeholder="পরিচিতি (বাংলা)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <textarea
          rows={2}
          value={authBioEn}
          onChange={(e) => setAuthBioEn(e.target.value)}
          placeholder="Short Bio (English)"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <input
          type="text"
          value={authAvatar}
          onChange={(e) => setAuthAvatar(e.target.value)}
          placeholder="Avatar Image URL"
          className="w-full px-3 py-2 text-xs border border-slate-300 rounded"
        />
        <button
          type="submit"
          disabled={saving || !isAdmin}
          className="px-4 py-2 text-xs font-semibold bg-[#0B1B36] text-white rounded"
        >
          {authEditId ? 'Update Author' : 'Add Author'}
        </button>
      </form>

      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-bold text-[#0B1B36] mb-3">Newsroom Authors ({authors.length})</h2>
        <div className="divide-y divide-slate-100 text-xs">
          {authors.map((a) => (
            <div key={a.id} className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="font-semibold text-[#0B1B36]">
                  {a.nameEn} · {a.nameBn}
                </div>
                <div className="text-slate-500">{a.roleTitle}</div>
              </div>
              {isAdmin && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthEditId(a.id);
                      setAuthNameBn(a.nameBn);
                      setAuthNameEn(a.nameEn);
                      setAuthRoleTitle(a.roleTitle);
                      setAuthBioBn(a.bioBn || '');
                      setAuthBioEn(a.bioEn || '');
                      setAuthAvatar(a.avatarUrl || '');
                    }}
                    className="p-1.5 hover:bg-slate-100 rounded"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteDoc(doc(db, 'authors', a.id));
                      await Promise.all([onRefresh(), refreshPortalData()]);
                    }}
                    className="p-1.5 text-red-600 hover:bg-red-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

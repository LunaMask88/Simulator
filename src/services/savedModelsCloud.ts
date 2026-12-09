import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { sanitizeSimModelForSave } from '../sim/savedModels';
import type { SavedModelRecord, SavedModelSource, SimModel } from '../sim/types';

const COLLECTION_PATH = 'savedModels';

function timestampToIso(ts: unknown): string {
  if (ts && typeof ts === 'object' && 'toDate' in ts) {
    try {
      return (ts as Timestamp).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (typeof ts === 'string' && ts) return ts;
  return new Date().toISOString();
}

export function subscribeUserSavedModels(
  uid: string,
  onUpdate: (records: SavedModelRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  const q = query(
    collection(db, COLLECTION_PATH),
    where('ownerId', '==', uid),
    limit(50)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: SavedModelRecord[] = [];
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        const model = data.model as SimModel | undefined;
        if (!model || !Array.isArray(model.nodes)) continue;
        const source: SavedModelSource = data.source === 'ai' ? 'ai' : 'manual';
        items.push({
          id: docSnap.id,
          ownerId: typeof data.ownerId === 'string' ? data.ownerId : uid,
          name: typeof data.name === 'string' ? data.name : model.name,
          description:
            typeof data.description === 'string'
              ? data.description
              : model.description ?? '',
          source,
          nodeCount:
            typeof data.nodeCount === 'number'
              ? data.nodeCount
              : model.nodes.length,
          edgeCount:
            typeof data.edgeCount === 'number'
              ? data.edgeCount
              : model.edges.length,
          resourceCount:
            typeof data.resourceCount === 'number'
              ? data.resourceCount
              : model.resources.length,
          model,
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
          syncedToCloud: true,
        });
      }
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, COLLECTION_PATH);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveModelToCloud(
  uid: string,
  record: SavedModelRecord,
  existsInCloud: boolean
): Promise<void> {
  const cleanModel = sanitizeSimModelForSave(
    record.model,
    record.name,
    record.description
  );
  const docPath = `${COLLECTION_PATH}/${record.id}`;
  const docRef = doc(db, COLLECTION_PATH, record.id);

  try {
    if (existsInCloud) {
      await updateDoc(docRef, {
        name: cleanModel.name,
        description: cleanModel.description,
        source: record.source,
        nodeCount: cleanModel.nodes.length,
        edgeCount: cleanModel.edges.length,
        resourceCount: cleanModel.resources.length,
        model: cleanModel,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        id: record.id,
        ownerId: uid,
        name: cleanModel.name,
        description: cleanModel.description,
        source: record.source,
        nodeCount: cleanModel.nodes.length,
        edgeCount: cleanModel.edges.length,
        resourceCount: cleanModel.resources.length,
        model: cleanModel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsInCloud ? OperationType.UPDATE : OperationType.CREATE,
      docPath
    );
  }
}

export async function renameCloudSavedModel(
  id: string,
  name: string,
  description: string
): Promise<void> {
  const docPath = `${COLLECTION_PATH}/${id}`;
  try {
    await updateDoc(doc(db, COLLECTION_PATH, id), {
      name: name.trim().slice(0, 120) || '未命名仿真模型',
      description: description.trim().slice(0, 600),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function deleteCloudSavedModel(id: string): Promise<void> {
  const docPath = `${COLLECTION_PATH}/${id}`;
  try {
    await deleteDoc(doc(db, COLLECTION_PATH, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

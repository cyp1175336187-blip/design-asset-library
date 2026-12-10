import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { isSafeStorageKey, storageObjectPath } from './storage.ts'
import {
  acceptAttribute,
  classifySelectedFiles,
  classifySelection,
  dataTransferHasDirectory,
  DIRECTORY_UPLOAD_ERROR,
  MAX_UPLOAD_FILES,
  filesToRetry,
  partialUploadMessage,
  planAssets,
  selectionError,
  selectionSummary,
  tagsFromFileName,
} from './uploads.ts'

function many(count: number) {
  return Array.from({ length: count }, (_, index) => ({ relativePath: `file-${index}.otf` }))
}

function source(path: string) {
  return readFileSync(new URL(path, import.meta.url), 'utf8')
}

describe('single and multiple files', () => {
  it('saves one design file as one asset named from that file', () => {
    const result = classifySelection([{ relativePath: 'Brand Display.otf', mime: '' }])
    assert.equal(selectionError(result), null)
    assert.equal(result.accepted.length, 1)
    assert.equal(result.title, 'Brand Display')
    assert.equal(result.primary?.originalName, 'Brand Display.otf')
    assert.equal(result.primary?.role, 'source')
    assert.equal(result.primary?.mime, 'font/otf')
    assert.equal(result.preview, null)
    assert.equal(selectionSummary(result), '这个文件会保存为同一条资产「Brand Display」。主文件：Brand Display.otf。没有单独的预览图。')
    assert.ok(result.tags.includes('Brand'))
    assert.ok(result.tags.includes('otf'))
    const plans = planAssets(result)
    assert.equal(plans.length, 1)
    assert.equal(plans[0]?.accepted.length, 1)
    assert.equal(plans[0]?.title, 'Brand Display')
    assert.deepEqual(plans[0]?.tags, result.tags)
  })

  it('uses a lone image as both the primary file and the preview', () => {
    const png = classifySelection([{ relativePath: 'shot.png', mime: 'image/png' }])
    assert.equal(png.primary?.role, 'preview')
    assert.equal(png.preview?.originalName, 'shot.png')
    assert.equal(png.primary?.mime, 'image/png')
    assert.equal(selectionSummary(png), '这个文件会保存为同一条资产「shot」，并作为预览图。')

    const jpeg = classifySelection([{ relativePath: 'shot.jpeg' }])
    assert.equal(jpeg.preview?.mime, 'image/jpeg')
    assert.equal(jpeg.primary?.role, 'preview')
  })

  it('stores each selected file on its own asset', () => {
    const result = classifySelectedFiles([
      { name: 'cover.png', mime: 'image/png' },
      { name: 'Brand.otf', mime: 'application/octet-stream' },
      { name: 'extra.ttf', mime: 'font/ttf' },
    ])
    assert.equal(selectionError(result), null)
    assert.equal(result.accepted.length, 3)
    const plans = planAssets(result)
    assert.equal(plans.length, 3)
    assert.deepEqual(
      plans.map((plan) => plan.primary.originalName),
      ['cover.png', 'Brand.otf', 'extra.ttf'],
    )
    assert.equal(plans[0]?.primary.role, 'preview')
    assert.equal(plans[0]?.primary.mime, 'image/png')
    assert.equal(plans[0]?.preview?.originalName, 'cover.png')
    assert.equal(plans[1]?.title, 'Brand')
    assert.equal(plans[1]?.primary.role, 'source')
    assert.equal(plans[1]?.primary.mime, 'font/otf')
    assert.equal(plans[1]?.preview, null)
    assert.equal(plans[2]?.primary.role, 'source')
    assert.equal(plans[2]?.primary.mime, 'font/ttf')
    assert.equal(plans[2]?.preview, null)
    assert.ok(!plans[1]?.tags.includes('png'))
    assert.ok(!plans[1]?.tags.includes('ttf'))
    assert.ok(!plans[0]?.tags.includes('otf'))
    const ownerId = '20e0940f-24bb-43dc-8f1d-7a2be5062178'
    const assetIds = [
      '2485dd58-1dd9-456b-9633-89bcbcedcc07',
      '3485dd58-1dd9-456b-9633-89bcbcedcc08',
      '4485dd58-1dd9-456b-9633-89bcbcedcc09',
    ]
    const objectIds = [
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    ]
    assert.deepEqual(
      plans.map((plan, index) => storageObjectPath(ownerId, assetIds[index] ?? '', objectIds[index] ?? '', plan.primary.extension)),
      [
        `${ownerId}/${assetIds[0]}/${objectIds[0]}.png`,
        `${ownerId}/${assetIds[1]}/${objectIds[1]}.otf`,
        `${ownerId}/${assetIds[2]}/${objectIds[2]}.ttf`,
      ],
    )
    for (const plan of plans) assert.equal(plan.accepted.length, 1)
    assert.equal(selectionSummary(result), '将创建 3 条资产，每个文件单独一条：cover.png、Brand.otf、extra.ttf。')
  })

  it('stores an svg and a design source as separate assets', () => {
    const result = classifySelection([{ relativePath: 'mark.svg' }, { relativePath: 'layout.fig' }])
    const plans = planAssets(result)
    assert.equal(plans.length, 2)
    assert.equal(plans[0]?.title, 'mark')
    assert.equal(plans[0]?.primary.role, 'preview')
    assert.equal(plans[0]?.preview?.originalName, 'mark.svg')
    assert.equal(plans[1]?.title, 'layout')
    assert.equal(plans[1]?.primary.role, 'source')
    assert.equal(plans[1]?.preview, null)
    assert.ok(!plans[1]?.tags.includes('svg'))
    assert.ok(!plans[0]?.tags.includes('fig'))
  })

  it('uses a lone svg as the preview and the primary file', () => {
    const result = classifySelection([{ relativePath: 'mark.svg', mime: 'image/svg+xml' }])
    assert.equal(result.primary?.role, 'preview')
    assert.equal(result.preview?.relativePath, 'mark.svg')
    assert.equal(result.primary?.mime, 'image/svg+xml')
  })
})

describe('poster assets', () => {
  it('creates one asset and cover for each of three images', () => {
    const result = classifySelection([
      { relativePath: '海报一.jpg', mime: 'image/jpeg' },
      { relativePath: '海报二.jpeg' },
      { relativePath: '海报三.png', mime: 'image/png' },
    ])
    assert.equal(selectionError(result), null)
    const plans = planAssets(result)
    assert.equal(plans.length, 3)
    assert.deepEqual(
      plans.map((plan) => plan.primary.originalName),
      ['海报一.jpg', '海报二.jpeg', '海报三.png'],
    )
    for (const plan of plans) {
      assert.equal(plan.accepted.length, 1)
      assert.equal(plan.preview?.relativePath, plan.primary.relativePath)
      assert.equal(plan.primary.role, 'preview')
    }
    assert.equal(selectionSummary(result), '将创建 3 条资产，每个文件单独一条：海报一.jpg、海报二.jpeg、海报三.png。')
    assert.deepEqual(plans[0]?.tags, ['海报一', 'jpg'])
    assert.deepEqual(plans[1]?.tags, ['海报二', 'jpeg'])
    assert.deepEqual(plans[2]?.tags, ['海报三', 'png'])
    assert.equal(planAssets(classifySelection([{ relativePath: 'a.webp' }, { relativePath: 'b.webp' }])).length, 2)
    assert.deepEqual(
      plans.map((plan) => plan.accepted.map((file) => file.relativePath)),
      [['海报一.jpg'], ['海报二.jpeg'], ['海报三.png']],
    )
    const requests = plans.map((plan) => ({
      category: 'poster-design',
      title: plan.title,
      files: plan.accepted.map((file) => file.relativePath),
    }))
    assert.deepEqual(
      requests.map((request) => request.category),
      ['poster-design', 'poster-design', 'poster-design'],
    )
  })

  it('stores a design source and its preview as separate assets', () => {
    const result = classifySelection([{ relativePath: '海报.psd' }, { relativePath: '海报.jpg' }])
    const plans = planAssets(result)
    assert.equal(plans.length, 2)
    assert.equal(plans[0]?.title, '海报')
    assert.equal(plans[0]?.primary.originalName, '海报.psd')
    assert.equal(plans[0]?.preview, null)
    assert.deepEqual(plans[0]?.tags, ['海报', 'psd'])
    assert.equal(plans[1]?.title, '海报')
    assert.equal(plans[1]?.primary.originalName, '海报.jpg')
    assert.equal(plans[1]?.preview?.originalName, '海报.jpg')
    assert.deepEqual(plans[1]?.tags, ['海报', 'jpg'])
    assert.equal(selectionSummary(result), '将创建 2 条资产，每个文件单独一条：海报.psd、海报.jpg。')
  })

  it('splits a mixed buygogo selection so file names stay on their own assets', () => {
    const names = [
      'buygogo (banner).psd',
      '封面.jpg',
      'buygogo（推广宣传图片）.png',
      'buggogo (ios).png',
      'buggogo（安卓）.jpg',
    ]
    const result = classifySelection(names.map((relativePath) => ({ relativePath })))
    assert.equal(selectionError(result), null)
    const plans = planAssets(result)
    assert.equal(plans.length, names.length)
    assert.deepEqual(
      plans.map((plan) => plan.primary.originalName),
      names,
    )
    assert.deepEqual(
      plans.map((plan) => plan.title),
      ['buygogo (banner)', '封面', 'buygogo（推广宣传图片）', 'buggogo (ios)', 'buggogo（安卓）'],
    )
    for (const plan of plans) {
      assert.equal(plan.accepted.length, 1)
      assert.equal(plan.accepted[0]?.originalName, plan.primary.originalName)
      assert.deepEqual(plan.tags, tagsFromFileName(plan.primary.originalName))
      for (const other of plans) {
        if (other === plan) continue
        assert.equal(plan.tags.includes(other.title), false)
      }
    }
    const psd = plans[0]
    assert.equal(psd?.primary.role, 'source')
    assert.equal(psd?.preview, null)
    for (const foreign of ['jpg', 'png', '封面', '推广', '安卓', 'ios', 'buggogo']) {
      assert.equal(psd?.tags.includes(foreign), false)
    }
    assert.equal(plans[1]?.preview?.relativePath, '封面.jpg')
    assert.equal(plans[1]?.primary.role, 'preview')
    assert.equal(plans[2]?.preview?.relativePath, 'buygogo（推广宣传图片）.png')
    assert.ok(plans[2]?.tags.includes('buygogo（推广宣传图片）'))
    assert.equal(plans[2]?.tags.includes('psd'), false)
    assert.equal(plans[3]?.preview?.relativePath, 'buggogo (ios).png')
    assert.equal(plans[3]?.tags.includes('安卓'), false)
    assert.equal(plans[4]?.preview?.relativePath, 'buggogo（安卓）.jpg')
    assert.equal(plans[4]?.tags.includes('推广'), false)
    assert.equal(
      selectionSummary(result),
      '将创建 5 条资产，每个文件单独一条：buygogo (banner).psd、封面.jpg、buygogo（推广宣传图片）.png、buggogo (ios).png 等 5 个文件。',
    )
    const ownerId = '20e0940f-24bb-43dc-8f1d-7a2be5062178'
    const objectId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const assetIds = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      '33333333-3333-4333-8333-333333333333',
      '44444444-4444-4444-8444-444444444444',
      '55555555-5555-4555-8555-555555555555',
    ]
    const paths = plans.map((plan, index) => storageObjectPath(ownerId, assetIds[index] ?? '', objectId, plan.primary.extension))
    assert.equal(new Set(paths).size, names.length)
    for (const [index, plan] of plans.entries()) {
      assert.equal(isSafeStorageKey(paths[index] ?? ''), true)
      assert.equal((paths[index] ?? '').includes(plan.primary.originalName), false)
      assert.equal(plan.primary.originalName, names[index])
    }
  })

  it('reports created assets and keeps only failed files for retry', () => {
    assert.deepEqual(filesToRetry(['海报一.jpg', '海报二.jpg', '海报三.jpg'], ['海报二.jpg']), ['海报二.jpg'])
    const message = partialUploadMessage(2, [{ name: '海报二.jpg', message: '超过了允许的大小。' }])
    assert.match(message ?? '', /已创建 2 条资产/)
    assert.match(message ?? '', /海报二\.jpg/)
    assert.match(message ?? '', /重新上传/)
    assert.match(partialUploadMessage(0, [{ name: '海报一.jpg', message: '上传失败' }]) ?? '', /没有创建资产/)
  })
})

describe('storage keys', () => {
  const ownerId = '20e0940f-24bb-43dc-8f1d-7a2be5062178'
  const assetId = '2485dd58-1dd9-456b-9633-89bcbcedcc07'
  const objectId = '11111111-1111-4111-8111-111111111111'
  const otherObjectId = '22222222-2222-4222-8222-222222222222'

  it('keeps buygogo (banner).psd as the visible name and stores a safe key', () => {
    const name = 'buygogo (banner).psd'
    const result = classifySelection([{ relativePath: name }])
    assert.equal(result.primary?.originalName, name)
    assert.equal(result.title, 'buygogo (banner)')
    const path = storageObjectPath(ownerId, assetId, objectId, result.primary?.extension ?? '')
    assert.equal(path, `${ownerId}/${assetId}/${objectId}.psd`)
    assert.equal(isSafeStorageKey(path), true)
    assert.equal(isSafeStorageKey(`${ownerId}/${assetId}/${name}`), true)
    assert.notEqual(path, `${ownerId}/${assetId}/${name}`)
  })

  it('keeps Chinese names and fullwidth parentheses out of the storage key', () => {
    for (const name of ['海报（一）.jpg', 'buygogo（banner）.psd', 'my font preview.png']) {
      const result = classifySelection([{ relativePath: name }])
      assert.equal(result.primary?.originalName, name)
      const path = storageObjectPath(ownerId, assetId, objectId, result.primary?.extension ?? '')
      assert.equal(isSafeStorageKey(path), true)
      assert.equal(path.includes(name), false)
    }
    assert.equal(isSafeStorageKey(`${ownerId}/${assetId}/海报（一）.jpg`), false)
    assert.equal(isSafeStorageKey(`${ownerId}/${assetId}/buygogo（banner）.psd`), false)
    assert.notEqual(
      storageObjectPath(ownerId, assetId, objectId, 'psd'),
      storageObjectPath(ownerId, assetId, otherObjectId, 'psd'),
    )
  })
})

describe('folder rejection', () => {
  it('rejects a nested path instead of flattening it', () => {
    const result = classifySelection([{ relativePath: 'Icons/a.otf' }])
    assert.equal(result.accepted.length, 0)
    assert.equal(result.primary, null)
    assert.equal(selectionError(result), DIRECTORY_UPLOAD_ERROR)
  })

  it('rejects windows separators and parent traversal', () => {
    assert.equal(selectionError(classifySelection([{ relativePath: 'Icons\\a.otf' }])), DIRECTORY_UPLOAD_ERROR)
    const traversal = classifySelection([{ relativePath: 'Icons/../secret.otf' }])
    assert.equal(traversal.accepted.length, 0)
    assert.equal(selectionError(traversal), DIRECTORY_UPLOAD_ERROR)
  })

  it('rejects an expanded directory drop even when file names are flat', () => {
    const result = classifySelectedFiles([
      { name: 'a.otf', webkitRelativePath: 'Icons/a.otf', mime: 'font/otf' },
      { name: 'b.png', webkitRelativePath: 'Icons/b.png', mime: 'image/png' },
    ])
    assert.equal(result.accepted.length, 0)
    assert.equal(selectionError(result), DIRECTORY_UPLOAD_ERROR)
  })

  it('prefers the folder error when a batch also contains an unsupported file', () => {
    const result = classifySelection([{ relativePath: 'notes.txt' }, { relativePath: 'Folder/a.otf' }])
    assert.equal(selectionError(result), DIRECTORY_UPLOAD_ERROR)
  })

  it('detects a directory entry without reading its children', () => {
    assert.equal(
      dataTransferHasDirectory({
        items: [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }) }],
        files: [],
      }),
      true,
    )
    assert.equal(
      dataTransferHasDirectory({
        items: [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: false }) }],
        files: [{ webkitRelativePath: 'Icons/a.otf' }],
      }),
      true,
    )
    assert.equal(
      dataTransferHasDirectory({
        items: [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: false }) }],
        files: [{ webkitRelativePath: '' }],
      }),
      false,
    )
    assert.equal(
      dataTransferHasDirectory({
        items: [{ kind: 'string' }],
        files: [{ webkitRelativePath: 'plain.otf' }],
      }),
      false,
    )
  })
})

describe('selection guards', () => {
  it('rejects an empty selection', () => {
    assert.equal(selectionError(classifySelection([])), '请选择一个或多个文件。')
    assert.equal(selectionError(classifySelectedFiles([])), '请选择一个或多个文件。')
  })

  it('rejects unsupported files in an otherwise valid selection', () => {
    const result = classifySelection([{ relativePath: 'a.otf' }, { relativePath: 'notes.txt' }])
    assert.equal(result.accepted.length, 0)
    assert.match(selectionError(result) ?? '', /不支持的文件：notes\.txt/)
    assert.match(selectionError(result) ?? '', /jpeg/)
  })

  it('rejects duplicate file names', () => {
    const result = classifySelection([{ relativePath: ' a.otf ' }, { relativePath: 'a.otf' }])
    assert.match(selectionError(result) ?? '', /文件名重复：a\.otf/)
    assert.equal(result.accepted.length, 0)
  })

  it('rejects a file name that normalizes away', () => {
    assert.match(selectionError(classifySelection([{ relativePath: '..' }])) ?? '', /文件名无效/)
    assert.match(selectionError(classifySelection([{ relativePath: '   ' }])) ?? '', /文件名无效/)
  })

  it('accepts 200 files and rejects 201', () => {
    const accepted = classifySelection(many(MAX_UPLOAD_FILES))
    assert.equal(selectionError(accepted), null)
    const plans = planAssets(accepted)
    assert.equal(plans.length, MAX_UPLOAD_FILES)
    assert.ok(plans.every((plan) => plan.accepted.length === 1 && plan.preview === null))
    const overflow = classifySelection(many(MAX_UPLOAD_FILES + 1))
    assert.equal(overflow.accepted.length, 0)
    assert.match(selectionError(overflow) ?? '', /一次最多上传 200 个文件/)
    assert.equal(planAssets(overflow).length, 0)
  })

  it('keeps a multi-dot title and allows spaces in a file name', () => {
    const result = classifySelection([{ relativePath: 'my.font.otf' }, { relativePath: 'my font preview.png' }])
    const plans = planAssets(result)
    assert.deepEqual(
      plans.map((plan) => plan.title),
      ['my.font', 'my font preview'],
    )
    assert.equal(plans[0]?.primary.originalName, 'my.font.otf')
    assert.equal(plans[1]?.preview?.originalName, 'my font preview.png')
    assert.deepEqual(plans[1]?.tags, ['my', 'font', 'preview', 'png'])
    assert.equal(plans[0]?.tags.includes('png'), false)
  })
})

describe('upload surfaces', () => {
  it('offers individual files and does not enable a folder picker', () => {
    const form = source('../app/(shell)/upload/upload-form.tsx')
    const page = source('../app/(shell)/upload/page.tsx')
    const route = source('../app/api/upload/route.ts')
    const readme = source('../README.md')
    const library = source('./uploads.ts')
    const grid = source('../components/AssetGrid.tsx')

    assert.match(form, /planAssets/)
    assert.match(form, /filesToRetry/)
    assert.match(form, /multiple/)
    assert.match(form, /onDragOverCapture/)
    assert.match(form, /onDropCapture/)
    assert.match(form, /dataTransferHasDirectory/)
    assert.match(form, /new DataTransfer/)
    assert.doesNotMatch(form, /webkitdirectory/)
    assert.doesNotMatch(form, /directory\s*[:=]/)
    assert.doesNotMatch(form, /createReader|readEntries/)
    assert.doesNotMatch(form, /classifyFolder|folderError/)

    assert.match(page, /每个文件各自成为一条资产/)
    assert.match(page, /拖入文件夹会被拒绝/)
    assert.doesNotMatch(page, /同一条资产/)
    assert.doesNotMatch(page, /上传文件夹|一次选择一个文件夹/)

    assert.match(route, /classifySelection/)
    assert.match(route, /selectionError/)
    assert.match(route, /planAssets/)
    assert.match(route, /每个文件需要单独保存为一条资产/)
    assert.doesNotMatch(route, /classifyFolder|folderError/)

    assert.match(readme, /每个文件各自成为一条资产/)
    assert.match(readme, /不再合成一条/)
    assert.match(readme, /不会递归上传/)
    assert.match(readme, /不会自动拆开/)
    assert.doesNotMatch(readme, /仍保存为\*\*一条\*\*资产/)
    assert.doesNotMatch(readme, /选择\*\*一个\*\*文件夹/)

    assert.match(grid, /每个文件单独成为一条资产/)
    assert.match(grid, /不能上传文件夹/)
    assert.doesNotMatch(grid, /保存为同一条资产/)

    assert.doesNotMatch(library, /classifyFolder|folderError|MAX_FOLDER_FILES|webkitdirectory/)
    assert.match(acceptAttribute(), /\.otf/)
    assert.match(acceptAttribute(), /\.jpeg/)
    assert.doesNotMatch(acceptAttribute(), /directory/)
  })
})

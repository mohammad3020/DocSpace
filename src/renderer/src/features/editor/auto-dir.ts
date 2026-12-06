import { Extension } from '@tiptap/core'

/**
 * Sets `dir="auto"` on block nodes so each paragraph follows the first
 * strong character (Persian/Arabic → RTL, Latin → LTR).
 */
export const AutoDir = Extension.create({
  name: 'autoDir',

  addGlobalAttributes() {
    return [
      {
        types: [
          'paragraph',
          'heading',
          'blockquote',
          'listItem',
          'tableCell',
          'tableHeader'
        ],
        attributes: {
          dir: {
            default: 'auto',
            parseHTML: (element) => element.getAttribute('dir') || 'auto',
            renderHTML: (attributes) => {
              if (!attributes.dir || attributes.dir === 'auto') {
                return { dir: 'auto' }
              }
              return { dir: attributes.dir as string }
            }
          }
        }
      }
    ]
  }
})

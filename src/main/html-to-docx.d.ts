declare module 'html-to-docx' {
  function HTMLtoDOCX(
    htmlString: string,
    headerHTML?: string | null,
    documentOptions?: Record<string, unknown>,
    footerHTML?: string | null
  ): Promise<Buffer | ArrayBuffer>

  export default HTMLtoDOCX
}

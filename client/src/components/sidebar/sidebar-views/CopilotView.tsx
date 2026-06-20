import { useCopilot } from "@/context/CopilotContext"
import { useFileSystem } from "@/context/FileContext"
import { useSocket } from "@/context/SocketContext"
import useResponsive from "@/hooks/useResponsive"
import { SocketEvent } from "@/types/socket"
import { useEffect, useRef } from "react"
import toast from "react-hot-toast"
import { LuClipboardPaste, LuCopy, LuRepeat, LuSquare } from "react-icons/lu"
import ReactMarkdown from "react-markdown"
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter"
import { dracula } from "react-syntax-highlighter/dist/esm/styles/prism"

function CopilotView() {
    const {socket} = useSocket()
    const { viewHeight } = useResponsive()
    const { generateCode, output, isRunning, setInput, cancelGeneration } =
        useCopilot()
    const { activeFile, updateFileContent, setActiveFile } = useFileSystem()

    const cancelRef = useRef(cancelGeneration)
    useEffect(() => {
        cancelRef.current = cancelGeneration
    }, [cancelGeneration])

    useEffect(() => {
        return () => {
            cancelRef.current()
        }
    }, [])

    const copyOutput = async () => {
        try {
            const content = output.replace(/```[\w]*\n?/g, "").trim()
            await navigator.clipboard.writeText(content)
            toast.success("Output copied to clipboard")
        } catch (error) {
            toast.error("Unable to copy output to clipboard")
            console.log(error)
        }
    }

    const pasteCodeInFile = () => {
        if (activeFile) {
            const fileContent = activeFile.content
                ? `${activeFile.content}\n`
                : ""
            const content = `${fileContent}${output.replace(/```[\w]*\n?/g, "").trim()}`
            updateFileContent(activeFile.id, content)
            setActiveFile({ ...activeFile, content })
            toast.success("Code pasted into file")
            socket.emit(SocketEvent.FILE_UPDATED, {
                fileId: activeFile.id,
                newContent: content,
            })
        } else {
            toast.error("No file is open")
        }
    }

    const replaceCodeInFile = () => {
        if (activeFile) {
            const isConfirmed = confirm(
                `Are you sure you want to replace the code in the file?`,
            )
            if (!isConfirmed) return
            const content = output.replace(/```[\w]*\n?/g, "").trim()
            updateFileContent(activeFile.id, content)
            setActiveFile({ ...activeFile, content })
            toast.success("Code replaced in file")
            socket.emit(SocketEvent.FILE_UPDATED, {
                fileId: activeFile.id,
                newContent: content,
            })
        } else {
            toast.error("No file is open")
        }
    }

    return (
        <div
            className="flex max-h-full min-h-[400px] w-full flex-col gap-2 p-4"
            style={{ height: viewHeight }}
        >
            <h1 className="view-title">Copilot</h1>
            <textarea
                className="min-h-[120px] w-full rounded-md border-none bg-darkHover p-2 text-white outline-none"
                placeholder="What code do you want to generate?"
                onChange={(e) => setInput(e.target.value)}
                disabled={isRunning}
            />
            <div className="flex gap-2">
                <button
                    className={`flex-1 flex justify-center rounded-md p-2 font-bold outline-none transition-colors ${
                        isRunning
                            ? "bg-red-500 text-white hover:bg-red-600"
                            : "bg-primary text-black hover:bg-primary/90"
                    }`}
                    onClick={isRunning ? cancelGeneration : generateCode}
                >
                    {isRunning ? (
                        <>
                            <LuSquare className="mr-2 mt-0.5" size={16} />
                            Stop
                        </>
                    ) : (
                        "Generate Code"
                    )}
                </button>
            </div>
            {output && (
                <div className="flex flex-col gap-2 pt-2">
                    <div className="flex justify-between items-center">
                        <span className="text-sm text-gray-400">
                            Generated code
                        </span>
                        <div className="flex gap-3">
                            <button
                                title="Copy to clipboard"
                                onClick={copyOutput}
                                className="text-gray-400 hover:text-white transition-colors"
                            >
                                <LuCopy size={18} />
                            </button>
                            <button
                                title="Replace current file"
                                onClick={replaceCodeInFile}
                                className="text-gray-400 hover:text-white transition-colors"
                            >
                                <LuRepeat size={18} />
                            </button>
                            <button
                                title="Append to current file"
                                onClick={pasteCodeInFile}
                                className="text-gray-400 hover:text-white transition-colors"
                            >
                                <LuClipboardPaste size={18} />
                            </button>
                        </div>
                    </div>
                    <div className="flex gap-2">
                        <button
                            className="flex-1 rounded-md bg-darkHover p-2 text-sm text-white hover:bg-darkHover/80 transition-colors"
                            onClick={pasteCodeInFile}
                        >
                            <LuClipboardPaste className="inline mr-2 mb-0.5" size={16} />
                            Insert into editor
                        </button>
                        <button
                            className="flex-1 rounded-md bg-darkHover p-2 text-sm text-white hover:bg-darkHover/80 transition-colors"
                            onClick={replaceCodeInFile}
                        >
                            <LuRepeat className="inline mr-2 mb-0.5" size={16} />
                            Replace file
                        </button>
                    </div>
                </div>
            )}
            <div className="h-full rounded-lg w-full overflow-y-auto p-0">
                <ReactMarkdown
                    components={{
                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
                        code({ inline, className, children, ...props }: any) {
                            const match = /language-(\w+)/.exec(className || "")
                            const language = match ? match[1] : "javascript"

                            return !inline ? (
                                <SyntaxHighlighter
                                    style={dracula}
                                    language={language}
                                    PreTag="pre"
                                    className="!m-0 !h-full !rounded-lg !bg-gray-900 !p-2"
                                >
                                    {String(children).replace(/\n$/, "")}
                                </SyntaxHighlighter>
                            ) : (
                                <code className={className} {...props}>
                                    {children}
                                </code>
                            )
                        },
                        pre({ children }) {
                            return <pre className="h-full">{children}</pre>
                        },
                    }}
                >
                    {output}
                </ReactMarkdown>
            </div>
        </div>
    )
}

export default CopilotView

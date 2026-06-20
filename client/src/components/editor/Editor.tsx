import { useAppContext } from "@/context/AppContext"
import { useFileSystem } from "@/context/FileContext"
import { useSettings } from "@/context/SettingContext"
import { useSocket } from "@/context/SocketContext"
import usePageEvents from "@/hooks/usePageEvents"
import useResponsive from "@/hooks/useResponsive"
import { editorThemes } from "@/resources/Themes"
import { FileSystemItem } from "@/types/file"
import { SocketEvent } from "@/types/socket"
import { color } from "@uiw/codemirror-extensions-color"
import { hyperLink } from "@uiw/codemirror-extensions-hyper-link"
import { LanguageName, loadLanguage } from "@uiw/codemirror-extensions-langs"
import CodeMirror, {
    Extension,
    ViewUpdate,
    scrollPastEnd,
} from "@uiw/react-codemirror"
import { EditorView } from "@codemirror/view"
import { useEffect, useMemo, useState, useRef, useCallback } from "react"
import toast from "react-hot-toast"
import { collaborativeHighlighting, updateRemoteUsers } from "./collaborativeHighlighting"

function Editor() {
    const { users, currentUser } = useAppContext()
    const { activeFile, setActiveFile, updateFileContent, flushPendingFileUpdates } = useFileSystem()
    const { theme, language, fontSize } = useSettings()
    const { socket } = useSocket()
    const { viewHeight } = useResponsive()
    const filteredUsers = useMemo(
        () => users.filter((u) => u.username !== currentUser.username),
        [users, currentUser],
    )
    const [extensions, setExtensions] = useState<Extension[]>([])
    const editorRef = useRef<any>(null)
    const [lastCursorPosition, setLastCursorPosition] = useState<number>(0)
    const [lastSelection, setLastSelection] = useState<{start?: number, end?: number}>({})
    const cursorMoveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
    const typingStartTimeoutRef = useRef<NodeJS.Timeout | null>(null)
    const typingPauseTimeoutRef = useRef<NodeJS.Timeout | null>(null)
    const isTypingRef = useRef<boolean>(false)
    const lastActiveFileIdRef = useRef<string | null>(null)

    const emitTypingStart = useCallback((cursorPosition: number, selectionStart?: number, selectionEnd?: number) => {
        if (!isTypingRef.current) {
            socket.emit(SocketEvent.TYPING_START, {
                cursorPosition,
                selectionStart,
                selectionEnd,
            })
            isTypingRef.current = true
        }

        if (typingPauseTimeoutRef.current) {
            clearTimeout(typingPauseTimeoutRef.current)
            typingPauseTimeoutRef.current = null
        }

        typingPauseTimeoutRef.current = setTimeout(() => {
            socket.emit(SocketEvent.TYPING_PAUSE)
            isTypingRef.current = false
            typingPauseTimeoutRef.current = null
        }, 1000)
    }, [socket])

    const flushTypingState = useCallback(() => {
        if (typingStartTimeoutRef.current) {
            clearTimeout(typingStartTimeoutRef.current)
            typingStartTimeoutRef.current = null
        }
        if (typingPauseTimeoutRef.current) {
            clearTimeout(typingPauseTimeoutRef.current)
            typingPauseTimeoutRef.current = null
        }
        if (isTypingRef.current) {
            socket.emit(SocketEvent.TYPING_PAUSE)
            isTypingRef.current = false
        }
    }, [socket])

    useEffect(() => {
        if (lastActiveFileIdRef.current && lastActiveFileIdRef.current !== activeFile?.id) {
            flushPendingFileUpdates(lastActiveFileIdRef.current)
            flushTypingState()
        }
        lastActiveFileIdRef.current = activeFile?.id || null
    }, [activeFile?.id, flushPendingFileUpdates, flushTypingState])

    useEffect(() => {
        return () => {
            flushTypingState()
        }
    }, [flushTypingState])

    const onCodeChange = (code: string, view: ViewUpdate) => {
        if (!activeFile) return

        const file: FileSystemItem = { ...activeFile, content: code }
        setActiveFile(file)

        const selection = view.state?.selection?.main
        const cursorPosition = selection?.head || 0
        const selectionStart = selection?.from
        const selectionEnd = selection?.to

        if (typingStartTimeoutRef.current) {
            clearTimeout(typingStartTimeoutRef.current)
        }
        typingStartTimeoutRef.current = setTimeout(() => {
            emitTypingStart(cursorPosition, selectionStart, selectionEnd)
            typingStartTimeoutRef.current = null
        }, 150)

        updateFileContent(activeFile.id, code)
    }

    // Handle cursor/selection changes without typing
    const handleSelectionChange = useCallback((view: ViewUpdate) => {
        if (!view.selectionSet) return

        const selection = view.state?.selection?.main
        const cursorPosition = selection?.head || 0
        const selectionStart = selection?.from
        const selectionEnd = selection?.to

        // Check if cursor or selection actually changed
        const cursorChanged = cursorPosition !== lastCursorPosition
        const selectionChanged = selectionStart !== lastSelection.start || selectionEnd !== lastSelection.end

        if (cursorChanged || selectionChanged) {
            setLastCursorPosition(cursorPosition)
            setLastSelection({ start: selectionStart, end: selectionEnd })

            // Clear existing timeout
            if (cursorMoveTimeoutRef.current) {
                clearTimeout(cursorMoveTimeoutRef.current)
            }

            // Debounce cursor move events
            cursorMoveTimeoutRef.current = setTimeout(() => {
                socket.emit(SocketEvent.CURSOR_MOVE, {
                    cursorPosition,
                    selectionStart,
                    selectionEnd
                })
            }, 100) // 100ms debounce
        }
    }, [lastCursorPosition, lastSelection, socket])

    // Listen wheel event to zoom in/out and prevent page reload
    usePageEvents()

    useEffect(() => {
        const extensions = [
            color,
            hyperLink,
            collaborativeHighlighting(),
            EditorView.updateListener.of(handleSelectionChange),
            scrollPastEnd(),
        ]
        const langExt = loadLanguage(language.toLowerCase() as LanguageName)
        if (langExt) {
            extensions.push(langExt)
        } else {
            toast.error(
                "Syntax highlighting is unavailable for this language. Please adjust the editor settings; it may be listed under a different name.",
                {
                    duration: 5000,
                },
            )
        }

        setExtensions(extensions)
    }, [filteredUsers, language, handleSelectionChange])

    // Update remote users when filteredUsers changes
    useEffect(() => {
        if (editorRef.current?.view) {
            editorRef.current.view.dispatch({
                effects: updateRemoteUsers.of(filteredUsers)
            })
        }
    }, [filteredUsers])

    return (
        <CodeMirror
            ref={editorRef}
            theme={editorThemes[theme]}
            onChange={onCodeChange}
            value={activeFile?.content}
            extensions={extensions}
            minHeight="100%"
            maxWidth="100vw"
            style={{
                fontSize: fontSize + "px",
                height: viewHeight,
                position: "relative",
            }}
        />
    )
}

export default Editor

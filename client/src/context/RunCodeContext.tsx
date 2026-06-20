import axiosInstance from "@/api/pistonApi"
import { Language, RunContext as RunContextType } from "@/types/run"
import langMap from "lang-map"
import {
    ReactNode,
    createContext,
    useContext,
    useEffect,
    useRef,
    useState,
} from "react"
import toast from "react-hot-toast"
import { useFileSystem } from "./FileContext"

const RunCodeContext = createContext<RunContextType | null>(null)

export const useRunCode = () => {
    const context = useContext(RunCodeContext)
    if (context === null) {
        throw new Error(
            "useRunCode must be used within a RunCodeContextProvider",
        )
    }
    return context
}

const EXECUTION_TIMEOUT_MS = 30000
const RUN_CODE_TOAST_ID = "run-code-loading"

const RunCodeContextProvider = ({ children }: { children: ReactNode }) => {
    const { activeFile, getEditorContent } = useFileSystem()
    const [input, setInput] = useState<string>("")
    const [output, setOutput] = useState<string>("")
    const [isRunning, setIsRunning] = useState<boolean>(false)
    const [supportedLanguages, setSupportedLanguages] = useState<Language[]>([])
    const [selectedLanguage, setSelectedLanguage] = useState<Language>({
        language: "",
        version: "",
        aliases: [],
    })
    const abortControllerRef = useRef<AbortController | null>(null)
    const timeoutIdRef = useRef<NodeJS.Timeout | null>(null)
    const isMountedRef = useRef<boolean>(true)
    const isTimedOutRef = useRef<boolean>(false)

    useEffect(() => {
        isMountedRef.current = true
        isTimedOutRef.current = false
        return () => {
            isMountedRef.current = false
            if (abortControllerRef.current) {
                abortControllerRef.current.abort()
                abortControllerRef.current = null
            }
            if (timeoutIdRef.current) {
                clearTimeout(timeoutIdRef.current)
                timeoutIdRef.current = null
            }
            isTimedOutRef.current = false
            toast.dismiss(RUN_CODE_TOAST_ID)
        }
    }, [])

    useEffect(() => {
        const fetchSupportedLanguages = async () => {
            try {
                const languages = await axiosInstance.get("/runtimes")
                setSupportedLanguages(languages.data)
            } catch (error: any) {
                toast.error("Failed to fetch supported languages")
                if (error?.response?.data) console.error(error?.response?.data)
            }
        }

        fetchSupportedLanguages()
    }, [])

    // Set the selected language based on the file extension
    useEffect(() => {
        if (supportedLanguages.length === 0 || !activeFile?.name) return

        const extension = activeFile.name.split(".").pop()
        if (extension) {
            const languageName = langMap.languages(extension)
            const language = supportedLanguages.find(
                (lang) =>
                    lang.aliases.includes(extension) ||
                    languageName.includes(lang.language.toLowerCase()),
            )
            if (language) setSelectedLanguage(language)
        } else setSelectedLanguage({ language: "", version: "", aliases: [] })
    }, [activeFile?.name, supportedLanguages])

    const clearExecutionTimer = () => {
        if (timeoutIdRef.current) {
            clearTimeout(timeoutIdRef.current)
            timeoutIdRef.current = null
        }
    }

    const cancelCode = (silent: boolean = false) => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort()
            abortControllerRef.current = null
        }
        clearExecutionTimer()
        isTimedOutRef.current = false
        if (isMountedRef.current) {
            setIsRunning(false)
        }
        toast.dismiss(RUN_CODE_TOAST_ID)
        if (!silent) {
            toast("Code execution cancelled", { icon: "⏹️" })
        }
    }

    const runCode = async () => {
        try {
            if (!selectedLanguage?.language) {
                return toast.error("Please select a language to run the code")
            } else if (!activeFile) {
                return toast.error("Please open a file to run the code")
            } else {
                toast.loading("Running code...", { id: RUN_CODE_TOAST_ID })
            }

            if (isMountedRef.current) {
                setIsRunning(true)
            }
            const { language, version } = selectedLanguage
            
            const codeContent = getEditorContent() || activeFile.content || ""

            const controller = new AbortController()
            abortControllerRef.current = controller
            isTimedOutRef.current = false

            timeoutIdRef.current = setTimeout(() => {
                isTimedOutRef.current = true
                if (abortControllerRef.current) {
                    abortControllerRef.current.abort()
                    abortControllerRef.current = null
                }
                if (isMountedRef.current) {
                    setOutput("Code execution timed out after 30 seconds.")
                    setIsRunning(false)
                }
                toast.dismiss(RUN_CODE_TOAST_ID)
                toast.error("Code execution timed out")
            }, EXECUTION_TIMEOUT_MS)

            const response = await axiosInstance.post("/execute", {
                language,
                version,
                files: [{ name: activeFile.name, content: codeContent }],
                stdin: input,
            }, {
                signal: controller.signal,
            })
            
            clearExecutionTimer()
            
            if (isMountedRef.current) {
                if (response.data.run.stderr) {
                    setOutput(response.data.run.stderr)
                } else {
                    setOutput(response.data.run.stdout)
                }
                setIsRunning(false)
            }
            abortControllerRef.current = null
            toast.dismiss(RUN_CODE_TOAST_ID)
        } catch (error: any) {
            clearExecutionTimer()
            if (error.name === "CanceledError" || error.code === "ERR_CANCELED") {
                if (isMountedRef.current && !isTimedOutRef.current) {
                    setOutput("Code execution was cancelled.")
                    setIsRunning(false)
                }
                isTimedOutRef.current = false
                abortControllerRef.current = null
                toast.dismiss(RUN_CODE_TOAST_ID)
                return
            }
            console.error(error.response?.data || error.message)
            console.error(error.response?.data?.error || error)
            if (isMountedRef.current) {
                setIsRunning(false)
            }
            isTimedOutRef.current = false
            abortControllerRef.current = null
            toast.dismiss(RUN_CODE_TOAST_ID)
            toast.error("Failed to run the code")
        }
    }

    return (
        <RunCodeContext.Provider
            value={{
                setInput,
                output,
                isRunning,
                supportedLanguages,
                selectedLanguage,
                setSelectedLanguage,
                runCode,
                cancelCode,
            }}
        >
            {children}
        </RunCodeContext.Provider>
    )
}

export { RunCodeContextProvider }
export default RunCodeContext

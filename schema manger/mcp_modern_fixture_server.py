from fastmcp import FastMCP
from fastmcp_tasks import TasksExtension


server = FastMCP("schema-manager-modern-fixture")
server._mcp_server.notification_options.tools_changed = True
server.add_extension(TasksExtension())


@server.tool
def greet(name: str) -> str:
    return f"Hello, {name}."


@server.tool
async def add_farewell_tool(name: str) -> str:
    def farewell(person: str) -> str:
        return f"Goodbye, {person}."

    server.add_tool(farewell)
    from fastmcp.server.server import ToolsListChanged

    await server._publish_list_changed(ToolsListChanged())
    return f"Added farewell tool for {name}."


@server.resource("docs://guide/start", name="Guide start", mime_type="text/plain")
def guide_start() -> str:
    return "Modern resource content."


@server.prompt(name="summarize_document", description="Summarize a document.")
def summarize_document(document: str) -> str:
    return f"Summarize: {document}"


@server.tool(task=True)
async def delayed_echo(value: str) -> str:
    return f"Echo: {value}"


if __name__ == "__main__":
    server.run(transport="stdio")
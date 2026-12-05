using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

// A real Windows executable exposing only synthetic public Orca responses.
public static class WindowsOrcaFixture
{
    public static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var json = new JavaScriptSerializer();
        if (args.Length > 0 && args[0] == "fixture-args")
        {
            Console.WriteLine(json.Serialize(args));
            return 0;
        }
        if (args.Length > 0 && args[0] == "fixture-exit")
        {
            Console.Error.WriteLine("synthetic CLI failure context");
            return 23;
        }
        if (args.Length > 0 && args[0] == "fixture-wait")
        {
            Thread.Sleep(30000);
            return 0;
        }
        var responses = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(Environment.GetEnvironmentVariable("REFRA_WINDOWS_RESPONSES")));
        object response;
        if (!responses.TryGetValue(string.Join("\u001f", args), out response))
        {
            Console.Error.WriteLine("Unexpected synthetic Orca command: " + json.Serialize(args));
            return 19;
        }
        Console.WriteLine(json.Serialize(response));
        return 0;
    }
}
